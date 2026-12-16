# [core/animation] Parametric Elastic Easing Boundary Guarantees and Sampling

- **Issue / Symptom**: Parametric damped harmonic oscillators ($e^{-\lambda t} \cos(\omega t)$) used for elastic animations can drift from boundary conditions due to floating point inaccuracies, resulting in jumps at $t = 0$ or $t = 1$. Furthermore, CSS transitions cannot natively parse parameterised spring/elastic curves like `cubic-bezier`.
- **Root Cause**: When computing $t = 0$ or $t = 1$, damped sine/cosine equations evaluate to fractional residuals ($1 \pm \epsilon$) unless strictly bounded. Additionally, CSS transitions require standard cubic beziers or modern CSS `linear(...)` piecewise approximations.
- **Solution / Workaround**: In `elasticAt`, clamp boundary evaluations explicitly ($t \le 0 \to 0$, $t \ge 1 \to 1$). In `easingToCss`, sample elastic curves over discrete intervals (e.g. 20 samples) to generate a standards-compliant CSS `linear(...)` function for performant GPU rendering.
