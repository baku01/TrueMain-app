// Merged over the shared layer's (`web/layers/common/app/app.config.ts`).
export default defineAppConfig({
  ui: {
    // The app's font-size steps (`--text-*` in `main.css`). tailwind-merge
    // knows `3xs` and `2xs` by their t-shirt shape but would read `text-mini`
    // and `text-compact` as colours, and drop one of `text-mini text-muted`
    // when a component merges its classes.
    tv: {
      twMergeConfig: {
        extend: {
          theme: {
            text: ['3xs', '2xs', 'mini', 'compact'],
          },
        },
      },
    },
  },
})
