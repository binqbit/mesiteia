// This script runs before the first paint, including in a Forge iframe where
// the browser can disallow local storage. Only appearance is stored here.
;(() => {
  const key = 'mesiteia.theme'
  const media = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  const subscribers = new Set()

  function apply(choice) {
    const preference = choice === 'light' || choice === 'dark' ? choice : 'system'
    const dark = preference === 'dark' || (preference === 'system' && media.matches)
    root.dataset.theme = dark ? 'dark' : 'light'
    root.dataset.preference = preference
    document.querySelector('meta[name="color-scheme"]').content = root.dataset.theme
    document.querySelector('meta[name="theme-color"]').content = dark ? '#1d1c1b' : '#fcfbf8'
    subscribers.forEach((notify) => notify())
  }

  let saved
  try {
    saved = localStorage.getItem(key)
  } catch {
    // The system preference still works when storage is disabled.
  }
  apply(saved)
  media.addEventListener('change', () => apply(root.dataset.preference))
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === key) apply(event.newValue)
  })

  window.mesiteiaTheme = {
    current: () => root.dataset.preference,
    subscribe(notify) {
      subscribers.add(notify)
      return () => subscribers.delete(notify)
    },
    choose(value) {
      apply(value)
      try {
        if (value === 'system') localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      } catch {
        // Keep the choice for this page only.
      }
    },
  }
})()
