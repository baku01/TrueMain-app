import { isLight, readThemeChoice } from '~/utils/app-theme'
import { paintAppIcon, paintTheme } from '~/composables/useAppTheme'

/**
 * The kept theme on the page before it first draws (`useAppTheme`), in the main
 * window and on the app icon. A palette theme also holds the colour mode to its own (light or dark
 * as it is), whatever the switch last said under TrueMain.
 */
export default defineNuxtPlugin({
  name: 'app-theme',
  setup() {
    // The panel's material is always dark. Never write the shared colour preference from its window.
    if (location.hash.startsWith('#/overlay/')) return
    const choice = readThemeChoice(localStorage)
    paintTheme(choice)
    if (choice.theme !== 'truemain') {
      const colorMode = useColorMode()
      const mode = isLight(choice.theme) ? 'light' : 'dark'
      if (colorMode.preference !== mode) colorMode.preference = mode
      void paintAppIcon(choice)
    }
  },
})
