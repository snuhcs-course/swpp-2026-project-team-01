# Design

Use the existing blue Thyme cat in `apps/web/public/thyme/blue-128.png`: it is the same illustration as the supplied `logo.png`, already has a close crop and is large enough for a 32–36px header box. Reusing it avoids a second 651KB copy and keeps the assistant and service mark consistent. Replace the clock-mask treatment in both shared header styles with the cat's actual blue image. The mark remains decorative beside the accessible live text name.

Load Plus Jakarta Sans once with `next/font/google` and expose it as `--font-wordmark`. Set the live wordmarks to weight 700 with close but readable tracking. Apply the same face and weight to the decorative footer text; adjust only its fluid size if measured text width exceeds the footer content box. Keep Geist Sans for the landing's other display titles and all prose.

Inspect 320px, 390px, 768px, 1440px and 2560px widths in Chromium, including the footer. Check that the cat is visibly large enough at phone size, no old clock appears beside a wordmark, and the footer text does not clip. Run the web build, lint, typecheck, tests, documentation check and OpenSpec validation.
