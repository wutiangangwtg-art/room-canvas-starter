// start is measured from the top of a vertical wall or the left of a horizontal one.
export function edges(room) {
  return [
    ['top', room.x, room.z, room.width, false, 1],
    ['right', room.x + room.width, room.z, room.depth, true, -1],
    ['bottom', room.x, room.z + room.depth, room.width, false, -1],
    ['left', room.x, room.z, room.depth, true, 1]
  ].map(([side, x, z, length, vertical, inward]) => ({
    side, x, z, length, vertical, inward,
    gaps: (room.openings ?? []).filter(o => o.side === side).sort((a, b) => a.start - b.start)
  }))
}

// Both sides of an internal opening must coincide, even with offset room origins.
export function apertures(rooms) {
  const result = []
  const byPosition = new Map()
  for (const room of rooms) {
    for (const { x, z, vertical, inward, gaps } of edges(room)) {
      for (const { start, width, kind } of gaps) {
        const a = vertical ? x : x + start
        const b = vertical ? z + start : z
        const key = [vertical, a.toFixed(6), b.toFixed(6), width.toFixed(6)].join('/')
        const match = byPosition.get(key)
        if (match && match.inward !== inward && match.kind === kind) {
          match.to = room.id
        } else {
          const opening = { x: a, z: b, vertical, inward, width, kind, from: room.id }
          result.push(opening)
          byPosition.set(key, opening)
        }
      }
    }
  }
  return result
}

// In an open-plan interior the camera should see across the adjacent zones.
export function connectedAreas(rooms) {
  const areas = new Map(rooms.map(room => [room.id, new Set([room.id])]))
  for (const { from, to, kind } of apertures(rooms)) {
    if (kind !== 'passage' || !to) continue
    const group = areas.get(from)
    for (const id of areas.get(to)) {
      group.add(id)
      areas.set(id, group)
    }
  }
  return areas
}
