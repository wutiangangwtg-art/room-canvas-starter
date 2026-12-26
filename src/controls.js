import { cabinetControls, cabinetFit } from './cabinet.js'
import { defaults, textureFile } from './workspace.js'
import { solar } from './walk.js'

function el(tag, text, cls) {
  const e = document.createElement(tag)
  if (text) e.textContent = text
  if (cls) e.className = cls
  return e
}
function action(text, fn, pressed) {
  const b = el('button', text)
  b.type = 'button'
  b.onclick = fn
  if (pressed !== undefined) b.setAttribute('aria-pressed', !!pressed)
  return b
}
function input(type, value, options) {
  const i = el('input')
  Object.assign(i, { type, value }, options)
  return i
}
function field(name, control) {
  const label = el('label', name)
  label.append(control)
  return label
}

export function drawCabinet(panel, room, pose, change, resize, focus) {
  const list = cabinetControls(room)
  const row = el('div', '', 'control-row')
  const size = cabinetFit(room, pose)
  let group
  panel.append(row)
  row.append(action('看近一点', focus))
  for (const item of list) {
    if (group !== item.group) {
      group = item.group
      panel.append(el('h3', group))
      if (group === '搬入预演' && size) {
        const dims = el('form', '', 'measure')
        const hint = el('p', size.label)
        for (const [key, title] of [['width','宽'], ['depth','深'], ['height','高']]) {
          const box = input('number', Math.round(size[key] * 1000), { min: 10, max: 5000, step: 1, required: true, name:key })
          dims.append(field(title + ' mm', box))
        }
        dims.append(el('button', '应用尺寸'))
        dims.onsubmit = e => {
          e.preventDefault()
          resize(Object.fromEntries([...new FormData(dims)].map(([k,v]) => [k, +v / 1000])))
        }
        panel.append(dims, hint)
      }
      panel.append(el('div', '', 'control-row'))
    }
    const label = pose[item.id] ? ({ move: '推回柜内', drawer: '合上抽屉', hide: '显示柜门',
      filter: '装回滤网', shelf: '装回层板' }[item.id] || item.label) : item.label
    const b = action(label, () => change(item.id), pose[item.id] || false)
    b.dataset.action = item.id
    if (item.id === 'move' && !size?.fits) b.disabled = true
    panel.lastElementChild.append(b)
  }
  if (size) panel.append(el('p', '沿示例路线试推，施工前请现场复尺。'))
}

export function drawSun(panel, settings, change) {
  const s = { ...settings }
  const date = input('date', s.date, { min: '2000-01-01', max: '2099-12-31' })
  const hour = input('range', s.hour * 60, { min: 0, max: 1435, step: 5 })
  const lat = input('number', s.latitude, { min:-90, max:90, step:.1, required:true })
  const north = input('number', s.north, { min:0, max:360, step:1, required:true })
  const reading = el('output')
  const row = el('div', '', 'control-row')
  const lamps = action('室内灯', () => { s.lamps = !s.lamps; apply(false) }, s.lamps)
  const reset = action('恢复默认光照', () => {
    Object.assign(s, defaults)
    date.value = s.date
    lat.value = s.latitude
    north.value = s.north
    hour.value = s.hour * 60
    apply(false)
  })
  function describe() {
    const m = Math.round(s.hour * 60), alt = solar(s).altitude
    reading.textContent = s.enabled ? [Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':') +
      (alt < 0 ? '　日落后' : '　太阳高度约 ' + Math.round(alt) + '°') : '默认光照'
    lamps.setAttribute('aria-pressed', s.lamps)
    for (const b of row.children) b.setAttribute('aria-pressed', s.enabled && s.date.endsWith(b.dataset.date))
  }
  function apply(enable = true) {
    if (enable) s.enabled = true
    describe()
    change({ ...s })
  }
  for (const [name, d] of [['春分','03-20'],['夏至','06-21'],['秋分','09-22'],['冬至','12-21']]) {
    const b = action(name, () => { date.value = s.date = s.date.slice(0,5)+d; apply() })
    b.dataset.date = d
    row.append(b)
  }
  date.onchange = () => { if (date.value && date.checkValidity()) { s.date = date.value; apply() } }
  hour.oninput = () => { s.hour = Number(hour.value)/60; apply() }
  for (const [control,key] of [[lat,'latitude'],[north,'north']]) control.onchange = () => {
    if (!control.reportValidity()) { control.value = s[key]; return }
    s[key] = Number(control.value)
    apply()
  }
  const light = el('div','','solar-controls')
  light.append(reading, field('当地太阳时', hour), row, field('日期',date), field('纬度 °',lat),
    field('北向顺时针角度 °',north), lamps,reset,el('p','以平面上方为 0°，日照仅供比较。'))
  describe()
  panel.append(light)
}

export function addSample(surface, submit) {
  const dialog = el('dialog', '', 'new-sample')
  dialog.setAttribute('aria-label', '添加样板')
  const form = el('form')
  const header = el('div','','side-head')
  const cancel = action('取消', () => dialog.close())
  header.append(el('h2','添加样板'),cancel)
  const title = input('text','',{ required:true,maxLength:70,placeholder:'样板名称' })
  const brand = input('text','',{maxLength:48}), code = input('text','',{maxLength:48})
  const color = input('color','#c9bba5'), hex = input('text',color.value,{required:true,pattern:'#[a-fA-F0-9]{6}'})
  const texture = input('file','',{accept:'image/jpeg,image/png,image/webp'})
  const width = input('number',1000,{min:100,max:10000,required:true})
  const height = input('number',1000,{min:100,max:10000,required:true})
  const rough = input('range',60,{min:5,max:100})
  const error = el('p')
  error.setAttribute('role','alert')
  const save = el('button','保存并应用','primary')
  color.oninput = () => { hex.value = color.value }
  hex.oninput = () => { if (hex.validity.valid) color.value = hex.value }
  const grid = el('div','','sample-fields')
  grid.append(field('品牌',brand),field('型号或色号',code),field('基础色',color),field('HEX',hex),
    field('纹理宽 mm',width),field('纹理高 mm',height))
  form.append(header,field('名称',title),grid,field('粗糙度',rough),field('贴图',texture),error,save)
  form.onsubmit = async event => {
    event.preventDefault()
    if (!title.value.trim()) return title.focus()
    save.disabled = true
    try {
      const item = { name:title.value.trim(), id:'sw-' + crypto.randomUUID(), color:hex.value,
        pattern:'plain', surface, roughness:+rough.value/100,
        repeat:[1000/+width.value,1000/+height.value] }
      if (brand.value.trim()) item.brand = brand.value.trim()
      if (code.value.trim()) item.code = code.value.trim()
      if (texture.files[0]) item.swatch = await textureFile(texture.files[0])
      if (!dialog.open) return
      submit(item)
      dialog.close()
    } catch(e) { error.textContent = e.message || '未能导入，请检查贴图。' }
    finally { save.disabled = false }
  }
  dialog.onclose = () => dialog.remove()
  dialog.append(form)
  document.body.append(dialog)
  dialog.showModal()
  title.focus()
}

export function stick(element, move, signal) {
  const knob = element.firstElementChild
  const reset = () => { knob.style.transform = ''; move(0,0) }
  const drag = e => {
    if (!element.hasPointerCapture(e.pointerId)) return
    const box = element.getBoundingClientRect()
    const x = e.clientX - box.left - box.width/2, y = e.clientY - box.top - box.height/2
    const scale = Math.max(25, Math.hypot(x,y))
    knob.style.transform = 'translate('+ x/scale*25 +'px,'+ y/scale*25 +'px)'
    move(x/scale,y/scale)
  }
  element.onpointerdown = e => { element.setPointerCapture(e.pointerId);drag(e) }
  element.onpointermove = drag
  element.onlostpointercapture = reset
  window.addEventListener('blur', reset, {signal})
}
