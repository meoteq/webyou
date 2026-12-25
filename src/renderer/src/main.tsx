import ReactDOM from 'react-dom/client'
import '@fontsource-variable/google-sans'
import '@fontsource/google-sans-code/400.css'
import '@fontsource/google-sans-code/500.css'
import '@fontsource/roboto-mono/400.css'
import '@fontsource/roboto-mono/500.css'
import './styles/tokens.css'
import './styles/app.css'
import './i18n'
import App, { MissingApi } from './App'
import { AppProvider } from './state/AppContext'
import { hasApi } from './lib/api'
import { installPointerFocusGuard } from './lib/focus-visible'

installPointerFocusGuard()

const container = document.getElementById('root')

if (container) {
  const root = ReactDOM.createRoot(container)
  root.render(hasApi() ? <AppProvider><App /></AppProvider> : <MissingApi />)
}
