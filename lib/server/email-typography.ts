// Email clients that permit web fonts load our hosted Geist files. Others use a
// close system sans fallback; every visible element also has an inline stack.
export const EMAIL_FONT_FAMILY = "'Geist',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";

export const EMAIL_FONT_STYLES = [
  `<style type="text/css">`,
  `@font-face{font-family:'Geist';font-style:normal;font-weight:400;src:url('https://findmeatime.com/fonts/Geist-Regular.ttf') format('truetype')}`,
  `@font-face{font-family:'Geist';font-style:normal;font-weight:600;src:url('https://findmeatime.com/fonts/Geist-SemiBold.ttf') format('truetype')}`,
  `</style>`,
].join("");
