const prompts = {
  basic: '请读仓库的 docs/START.md 和 AGENTS.md，根据我的平面图先做一个房间。每次只问一项，标出估算尺寸，资料不要公开。',
  detail: '请读仓库的 docs/START.md 和 AGENTS.md，先问我想比较哪种材料或查看哪条线路。每次只补一份资料，不猜走线，不公开项目。'
}

export function mountGuide(onStart) {
  const trigger = document.querySelector('#guide')
  if (!trigger) return
  document.querySelector('#start-guide')?.remove()
  const dialog = document.createElement('dialog')
  dialog.id = 'start-guide'
  dialog.setAttribute('aria-labelledby', 'start-title')
  dialog.innerHTML = `
    <div class="start-head">
      <h2 id="start-title">用我的户型</h2>
      <button id="start-close">关闭</button>
    </div>
    <div class="tabs" role="group" aria-label="选择起点">
      <button data-start="basic">基础 · 看空间</button>
      <button data-start="detail">深化 · 选材和线路</button>
    </div>
    <p id="start-tip">准备一张户型图、CAD 截图或正拍的图纸照片，指出一段已知长度。</p>
    <section id="start-detail" hidden>
      <h3>选一个最想解决的问题</h3>
      <dl>
        <dt>对比材质</dt><dd>给出漆色编号或板材照片，在同一视角比较两套搭配。</dd>
        <dt>核对柜体</dt><dd>补一张带尺寸的柜体立面图，先关联到房间。精确柜型另需建模。</dd>
        <dt>查看线路</dt><dd>提供对应的水电、照明或弱电图。只有点位时先查图，走向和高度有记录后再画线。</dd>
      </dl>
    </section>
    <section class="start-ai">
      <div class="start-head">
        <h3>把仓库链接和这句话发给 AI</h3>
        <button id="start-copy">复制提示词</button>
      </div>
      <p id="start-prompt" tabindex="0"></p>
      <p id="start-result" role="status"></p>
    </section>
    <p class="start-note">发图前遮住姓名、地址、电话和二维码，确认 AI 如何处理附件。</p>
    <form id="start-room" autocomplete="off">
      <h3>知道尺寸？直接预览一个房间</h3>
      <div class="start-dimensions">
        <label>净宽（米）<input name="width" type="number" min="0.5" max="100" step="any" inputmode="decimal" required></label>
        <label>进深（米）<input name="depth" type="number" min="0.5" max="100" step="any" inputmode="decimal" required></label>
        <label>层高（米）<input name="height" type="number" min="1" max="20" step="any" inputmode="decimal" required></label>
      </div>
      <div class="start-options">
        <label>房间名（选填）<input name="name" maxlength="40"></label>
        <label>示意家具<select name="kind">
          <option value="lounge">客厅</option>
          <option value="sleep">卧室</option>
          <option value="dining">餐厅</option>
          <option value="work">书房</option>
          <option value="empty">空房间</option>
        </select></label>
      </div>
      <p class="start-note">预览会替换当前示例，不自动保存。刷新后恢复示例。想保留搭配，请先在「换材」中导出方案。</p>
      <button type="submit" class="primary">预览房间</button>
    </form>`
  document.body.append(dialog)

  const get = selector => dialog.querySelector(selector)
  const form = get('#start-room')
  const prompt = get('#start-prompt')
  const result = get('#start-result')
  const choices = dialog.querySelectorAll('[data-start]')
  function choose(step) {
    for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.start === step))
    get('#start-tip').hidden = form.hidden = step !== 'basic'
    get('#start-detail').hidden = step !== 'detail'
    prompt.textContent = prompts[step]
    result.textContent = ''
  }
  for (const choice of choices) choice.onclick = () => choose(choice.dataset.start)
  choose('basic')

  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.onclick = () => {
    result.textContent = ''
    dialog.showModal()
    dialog.scrollTop = 0
  }
  get('#start-close').onclick = () => dialog.close()
  // Keep the viewer behind the dialog in its current room when Esc dismisses it.
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation()
  })

  get('#start-copy').onclick = async () => {
    const text = prompt.textContent
    try {
      await navigator.clipboard.writeText(text)
      if (dialog.open && prompt.textContent === text) result.textContent = '已复制。请另附仓库链接。'
    } catch {
      if (!dialog.open || prompt.textContent !== text) return
      prompt.focus()
      const range = document.createRange()
      range.selectNodeContents(prompt)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      result.textContent = '请手动复制上面的文字，另附仓库链接。'
    }
  }

  form.onsubmit = event => {
    event.preventDefault()
    if (form.hidden || !form.reportValidity()) return
    const fields = form.elements
    const name = fields.namedItem('name').value.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu, '').trim()
    const room = {
      name: name || '我的房间',
      width: fields.namedItem('width').valueAsNumber,
      depth: fields.namedItem('depth').valueAsNumber,
      height: fields.namedItem('height').valueAsNumber,
      kind: fields.namedItem('kind').value
    }
    dialog.close()
    onStart(room)
  }
}
