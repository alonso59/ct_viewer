# Non-Functional Requirements

Scope: measurable quality targets.
Read when: designing for performance, safety, privacy, or compatibility; writing TST-09.
Depends: none.

Design envelope: **500–3,000 cases per project**, ≈2–4 scans per case, ≤ 10k items.
Reference volume: abdominal CT 512×512×600 int16 `.nii.gz` (~180 MB compressed), local SSD, Chromium, integrated or better GPU.

| ID | Requirement | Pri | Target |
|---|---|---|---|
| NFR-01 | Open item → first slice visible (reference volume, local server) | M | < 3 s |
| NFR-02 | Slice scroll / W/L drag frame time (client-side) | M | ≥ 30 fps, target 60 |
| NFR-03 | Explorer with 10k items: filter + scroll | M | < 100 ms per interaction |
| NFR-04 | Index 1,000 items (headers + quick fingerprints) | M | < 60 s |
| NFR-05 | Mesh for one label (cached miss) | M | < 5 s |
| NFR-06 | Radiomics throughput reported per run; no UI blocking during runs | M | reported, not fixed |
| NFR-07 | Initial JS bundle: entry script + its `modulepreload` set, gzip -9, gated by `make bundle-size` (FE-05); growth of more than 25 KiB over the committed baseline (`frontend/bundle-baseline.json`) prints a warning, not a failure | M | ≤ 400 KiB gzip |
| NFR-08 | API process RSS at idle with 4 projects cached | M | ≤ 500 MB |
| NFR-09 | Browser memory with `VIEWER_MAX_LOADED=3` | M | ≤ 3 GB |
| NFR-10 | OCI image size | M | ≤ 1.5 GB |
| NFR-11 | `source` roots never modified (R1); `derived` writes only inside run folders or append-only datasets; explicit CUR-16 is the exception (ADR-0029); verified by TST-07 | M | mandatory |
| NFR-12 | No telemetry, no external requests (R5), verified by the E2E network allowlist (`e2e/network-allowlist.spec.ts`, TESTING §E2E specs) | M | mandatory |
| NFR-13 | Browsers: Chromium ≥ 120, Firefox ≥ 120, Safari ≥ 17 (WebGL2 required) | M | must |
| NFR-14 | Every curation event is durable once acknowledged (flushed before HTTP 201) | M | mandatory |
| NFR-15 | Reproducibility: re-running the same profile on unchanged inputs gives identical features | M | bitwise, or ≤ 1e-9 relative |
| NFR-16 | Not a medical device; the UI shows "Research use only" in About | M | mandatory |
| NFR-17 | PHI: DICOM sidecars and tags stay in the derived root; never in bundles, exports, logs or E2E artifacts; optional `anonymize: basic` (DCM-05). Source paths (folder names are often patient names) never go into URLs (Open mode `/open/{sid}`, `POST /fs/list`), logs (alias refs instead) or default dataset names. A source operation's patient-folder scope (`folders`, `settings.patient_folders`) is stored with the operation and its runs but removed from every source-operation and task-run API response (ADR-0040 §8) | M | mandatory |
| NFR-18 | Geometry fidelity: DICOM → NIfTI and NumPy → NIfTI keep world coordinates (voxel ↔ RAS mm) within 0.01 mm and never swap axes, verified by TST-13 | M | mandatory |
| NFR-19 | Browser request guard: a request whose Host is not loopback, `HOST`, the `PUBLIC_BASE_URL` host or an `ALLOWED_HOSTS` entry gets `host-not-allowed` (400); a non-GET/HEAD/OPTIONS request that a browser marks as sent by another origin (`Sec-Fetch-Site` other than `same-origin`/`none`, else an `Origin` that differs from `Host`) gets `cross-origin-request` (403). Responses carry `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` and an enforced Content Security Policy with `frame-ancestors 'none'` (ADR-0073, ADR-0075). | M | mandatory |
