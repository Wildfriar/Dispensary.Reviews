# Performance Findings: https://www.dispensary.reviews/ (lab-only attempt, INCOMPLETE)

Status: no CWV numbers could be measured. Every measurement path failed on the TLS certificate.

## Critical
- [CRITICAL] TLS certificate hostname mismatch on www.dispensary.reviews. Python/requests (render_page.py) reports "certificate is not valid for 'www.dispensary.reviews'" (CERTIFICATE_VERIFY_FAILED). curl also exits 60 (cert verify failure). Browsers will show a full-page interstitial, so real users never reach the age gate or the SPA. Fix first: issue/attach a cert covering www (SAN) or redirect www to the apex on a valid cert.
- [HIGH, tooling] PageSpeed Insights keyless quota exceeded (no API key). No PSI/Lighthouse data and no CrUX.

## Not measured (no data, do not infer)
LCP, INP, CLS, TTFB (curl timing before failure was ~1.0s, which is TLS-handshake time, not a valid TTFB), bundle size, resource waterfall.

## Skipped by decision
I did not retry with certificate verification disabled (curl -k, Lighthouse --ignore-certificate-errors). That was blocked by the permission system, and it would hide the very defect found. Needs user approval.

## Hypotheses to check once reachable (unverified)
- [MED] Age-gate modal on first paint may become the LCP element and delay it. Render it as static HTML/CSS, not after JS hydration.
- [MED] Hash-routed SPA: LCP content depends on JS bundle execution. Check bundle size, code splitting, and preload of hero image.
- [LOW] Reserve modal/page space to avoid CLS when the gate dismisses. Check INP on the "Enter" click handler.

## Next steps
1. Fix the www certificate and re-run.
2. Provide a Google API key (`/seo google setup`) or approve a Lighthouse run against an apex hostname with a valid cert.
