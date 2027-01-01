import '7.css/dist/7.css'
import './win7-about.css'

const params = new URLSearchParams(window.location.search)
const appName = params.get('name') || document.title

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function closeWindow(): void {
  try {
    window.close()
  } catch {
    // Closing can be blocked by the host; leave the window unchanged.
  }
}

function openGithub(): void {
  try {
    window.open('https://github.com/ExamAware/ExamAware2', '_blank', 'noopener')
  } catch {
    // External opening is handled by the host window policy.
  }
}

const app = document.getElementById('app')
if (app) {
  const windowElement = createElement('div', 'window active')
  const titleBar = createElement('div', 'title-bar')
  const titleText = createElement('div', 'title-bar-text', `${appName} 关于`)
  const titleControls = createElement('div', 'title-bar-controls')
  const closeButton = createElement('button')
  closeButton.setAttribute('aria-label', 'Close')
  closeButton.id = 'close-button'
  titleControls.append(closeButton)
  titleBar.append(titleText, titleControls)

  const body = createElement('div', 'window-body')
  const about = createElement('div', 'about-body')
  const heading = createElement('h2', undefined, appName)
  const version = createElement('p', undefined, `版本：${params.get('version') || ''}`)
  const codename = createElement('p', undefined, `Codename：${params.get('codename') || ''}`)
  const gitHash = createElement('p', undefined, `Git Hash：${params.get('gitHash') || ''}`)
  const actions = createElement('div', 'about-actions field-row')
  const githubButton = createElement('button', undefined, 'GitHub')
  githubButton.type = 'button'
  const okButton = createElement('button', undefined, '确定')
  okButton.type = 'button'
  actions.append(githubButton, okButton)
  about.append(heading, version, codename, gitHash, actions)
  body.append(about)
  windowElement.append(titleBar, body)
  app.append(windowElement)

  closeButton.addEventListener('click', closeWindow)
  okButton.addEventListener('click', closeWindow)
  githubButton.addEventListener('click', openGithub)
}
