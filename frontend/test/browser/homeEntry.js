// 本地 Vite 独立浏览器会话：playwright-cli --raw run-code --filename=frontend/test/browser/homeEntry.js
// 拦截全部 API；校验登录边界、草稿、画布和主题，不向线上提交消息。
// prettier-ignore
async page => {
  const check = (pass, reason) => { if (!pass) throw new Error(reason) }
  const origin = new URL(page.url()).origin
  if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw new Error('仅在本地测试页面运行')
  const branding = { name: 'k-graph-saas', logo: '/favicon.svg', title: '知识图谱，一步到位', login_bg: '' }
  const agent = { agent_id: 'home-fixture-agent', name: '测试助手', can_run: true, is_default: true, config_json: { context: {} }, configurable_items: {}, metadata: {} }
  const writes = []
  const resources = []
  let failHealth = false
  let release
  const health = new Promise(resolve => { release = resolve })
  const collect = request => resources.push(request.url())
  const api = async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && /\/agents\/sessions(?:\/[^/]+\/events)?$/.test(path)) writes.push(path)
    let json = { data: [], files: [], skills: [], projects: [], providers: [], config: {} }
    if (path.endsWith('/system/health')) {
      await health
      if (failHealth) return route.fulfill({ status: 503, json: { detail: '服务暂不可用' } })
      json = { status: 'ok' }
    }
    if (path.endsWith('/system/info')) json = { success: true, data: { branding, footer: { copyright: 'kris' } } }
    if (path.endsWith('/check-first-run')) json = { first_run: false }
    if (path.endsWith('/auth/me')) json = { id: 1, uid: 'home-fixture', username: '示例', role: 'user' }
    if (path === '/api/agent') json = { agents: [agent] }
    if (path === '/api/agent/home-fixture-agent') json = agent
    if (path === '/api/projects') json = []
    if (path.endsWith('/agents/sessions')) json = { data: [], has_more: false }
    await route.fulfill({ json })
  }
  const screen = page.viewportSize()
  const draftKey = 'yuxi:thread-input-draft:__draft__'
  const backup = await page.evaluate(key => {
    const stored = Object.fromEntries(['user_token', 'theme', key, 'chat-ui-store'].map(k => [k, localStorage.getItem(k)]))
    const session = Object.fromEntries(['redirect', 'yuxi:session-entry-draft'].map(k => [k, sessionStorage.getItem(k)]))
    localStorage.removeItem('user_token')
    localStorage.removeItem(key)
    return { stored, session }
  }, draftKey)
  const visual = () => page.locator('.knowledge-flow canvas').evaluate(el => el.toDataURL())
  const waitHome = () => page.locator('#home-title').waitFor()
  const input = page.locator('#home-prompt')
  const editor = page.locator('.agent-view .user-input').first()
  const frame = () => page.evaluate(() => new Promise(resolve => {
    const start = performance.now()
    const run = () => performance.now() - start > 130 ? resolve(true) : requestAnimationFrame(run)
    requestAnimationFrame(run)
  }))
  const layouts = []
  page.on('request', collect)
  await page.route('**/api/**', api)
  try {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
    await page.goto(origin)
    await page.waitForURL('**/login')
    await page.evaluate(() => {
      localStorage.setItem('user_token', 'home-fixture')
      localStorage.setItem('theme', 'light')
      localStorage.setItem('chat-ui-store', JSON.stringify({ sidebarCollapsed: false }))
    })
    await page.goto(origin)
    await page.getByRole('status').filter({ hasText: '正在连接服务' }).waitFor()
    release()
    await waitHome()
    check(await page.locator('#home-title').innerText() === branding.title, '标题与品牌不一致')
    check(await page.locator('.entry-model,.agent-preview').count() === 0, '仍伪装成模型或智能体选择器')
    check(await page.locator('.header-docs').getAttribute('href') === 'https://github.com/KrisWuli006/k-graph-saas/blob/main/docs/intro/quick-start.md', '文档地址错误')
    const toggle = page.locator('.theme-toggle')
    for (const label of ['深色模式', '自动', '浅色模式']) {
      await toggle.click()
      check((await toggle.getAttribute('aria-label')).includes(label), '主题没有切换到' + label)
      if (label === '自动') {
        await page.emulateMedia({ colorScheme: 'dark' })
        await page.waitForSelector('html.dark')
        await page.emulateMedia({ colorScheme: 'light' })
        await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
      }
    }
    for (const mode of ['light', 'dark']) {
      await page.evaluate(async mode => {
        const { useThemeStore } = await import('/src/shared/model/theme.js')
        useThemeStore().setTheme(mode)
      }, mode)
      for (const [width, height] of [[390, 844], [768, 768], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height })
        await frame()
        const result = await page.evaluate(() => {
          const heading = document.querySelector('#home-title').getBoundingClientRect()
          const footer = document.querySelector('.site-footer').getBoundingClientRect()
          const controls = [...document.querySelectorAll('.primary-button,.prompt-starters button,.theme-toggle,.header-chat,#home-prompt')]
          const box = document.querySelector('.knowledge-flow canvas')
          const luma = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0)
          const a = luma(getComputedStyle(document.querySelector('#home-prompt'), '::placeholder').color)
          const b = luma(getComputedStyle(document.querySelector('.entry-shell')).backgroundColor)
          return {
            contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05),
            fits: document.documentElement.scrollWidth <= innerWidth + 1 && heading.top >= 0 &&
              footer.bottom <= innerHeight + 1 && controls.length === 8 && controls.every(el => {
                const r = el.getBoundingClientRect()
                return r.left >= -1 && r.right <= innerWidth + 1 && r.width > 0 && r.bottom <= innerHeight + 1
              }),
            rendered: box.width > 0 && box.width <= box.clientWidth * 2 + 1 && box.getContext('2d').getImageData(0, 0, box.width, box.height).data.some((v, i) => i % 4 === 3 && v > 30)
          }
        })
        check(result.fits && result.rendered && result.contrast >= 4.5, JSON.stringify({ mode, width, height, ...result }))
        layouts.push({ mode, width, ...result })
      }
    }
    const start = await visual()
    await frame()
    check(await visual() !== start, '空闲时没有动画')
    await page.getByRole('button', { name: '暂停图谱动效' }).click()
    const paused = await visual()
    await frame()
    check(await visual() === paused, '暂停无效')
    await page.getByRole('button', { name: '播放图谱动效' }).click()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await frame()
    const still = await visual()
    await page.mouse.move(1100, 180)
    await frame()
    check(await visual() === still, '减少动态效果时指针仍驱动动画')
    check(await page.locator('.header-actions').evaluate(nav =>
      [...nav.querySelectorAll('a,button')].filter(el => el.offsetWidth).every(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })), '减少动态效果时导航被装饰层遮挡')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    for (const blank of ['', '  ']) {
      await input.fill(blank)
      await input.press('Enter')
      await editor.waitFor()
      check(!(await editor.innerText()).trim(), '空白创建了草稿')
      await page.goto(origin)
      await waitHome()
    }
    await input.fill('手写内容')
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await input.press('Shift+Enter')
    check(new URL(page.url()).pathname === '/', '输入法或换行触发路由')
    await page.getByRole('button', { name: '对比资料' }).click({ clickCount: 2 })
    const expected = (await input.inputValue()).trim()
    check(expected.startsWith('手写内容') && expected.split('共识与分歧').length === 2, '未保留手写草稿或模板重复')
    const engaged = await visual()
    await frame()
    check(await visual() === engaged, '输入后动画没有停止')
    await page.evaluate(key => localStorage.setItem(key, '已有草稿'), draftKey)
    await input.press('Enter')
    await page.waitForURL('**/agent')
    await page.waitForFunction(text => document.querySelector('.user-input')?.innerText.includes(text), expected)
    check((await editor.innerText()).includes('已有草稿'), '覆盖已有草稿')
    check(await page.locator('.chat-greeting-input h1').innerText() === branding.title, '工作台问候不正确')
    await page.reload()
    await editor.waitFor()
    check((await editor.innerText()).split('共识与分歧').length === 2, '重载重复插入')
    check(writes.length === 0, '未确认就执行了消息')
    check(!resources.some(url => /gsap|fontshare/.test(url)), '出现未请求的远程动效依赖')
    failHealth = true
    await page.goto(origin)
    await page.getByText('服务连接失败').waitFor()
    failHealth = false
    await page.getByRole('button', { name: /重\s*试/ }).click()
    await waitHome()
    Object.assign(branding, { name: '自定义产品', title: '组织资料，连接团队', logo: '/favicon.svg?custom', login_bg: '/login-bg.jpg?custom' })
    await page.reload()
    await waitHome()
    check(await page.locator('#home-title').innerText() === branding.title, '自定义标题丢失')
    check(await page.locator('.brand img').getAttribute('src') === branding.logo, '自定义图标丢失')
    await page.click('.header-chat')
    await editor.waitFor()
    check(await page.locator('.sidebar-brand .brand-logo').getAttribute('src') === branding.logo, '侧栏图标未跟随品牌配置')
    await page.getByRole('button', { name: '折叠侧边栏', exact: true }).click()
    check(await page.locator('.brand-logo-image').getAttribute('src') === branding.logo, '收起后图标丢失')
    branding.title = '团队知识与下一步行动'.repeat(14)
    await page.setViewportSize({ width: 768, height: 500 })
    await page.goto(origin)
    await waitHome()
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.documentElement.scrollHeight > 500), '矮屏长标题裁切')
    await page.evaluate(() => localStorage.removeItem('user_token'))
    await page.goto(origin)
    await page.waitForURL('**/login')
    await page.locator('.login-bg-image').waitFor({ state: 'attached' })
    check(await page.locator('.login-bg-image').getAttribute('src') === branding.login_bg, '自定义登录背景丢失')
    return { layouts, executionRequests: writes.length }
  } finally {
    release()
    page.off('request', collect)
    await page.unroute('**/api/**', api)
    if (screen) await page.setViewportSize(screen)
    await page.emulateMedia({ colorScheme: null, reducedMotion: null })
    await page.evaluate(({ stored, session }) => {
      for (const [storage, values] of [[localStorage, stored], [sessionStorage, session]]) {
        for (const [key, value] of Object.entries(values)) {
          if (value == null) storage.removeItem(key)
          else storage.setItem(key, value)
        }
      }
    }, backup)
  }
}
