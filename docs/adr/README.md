# Architecture Decision Records

Read only the ADR you need. To change a decision, add a new ADR with `Supersedes: ADR-XXXX` and set the old one to `Superseded`.

Template: `Status · Date · Context · Decision · Consequences · Rejected alternatives` (≤ 40 lines).

| ADR | Title | Status |
|---|---|---|
| 0001 | Web app first; Electron as a thin shell later | Accepted (amended by 0054) |
| 0002 | Project-folder storage; no database server | Accepted (amended by 0014; partially superseded by 0030 and 0044) |
| 0003 | Client-side rendering with NiiVue | Accepted |
| 0004 | No accounts; link sharing; reviewer name stamp | Accepted (amended by 0019, 0070) |
| 0005 | Register data in place with path aliases | Accepted (amended by 0014) |
| 0006 | Radiomics via engine adapter; PyRadiomics default; IBSI reference hidden from the GUI | Accepted (spike passed; pinned upstream commit; amended by 0016) |
| 0007 | One OCI image for Docker and udocker | Superseded by 0051 |
| 0008 | Drop MUI; Radix + tokens + codicons + dockview | Accepted (icons amended by 0079) |
| 0009 | Analytics on Parquet + DuckDB; ECharts for charts | Accepted |
| 0010 | QuPath-style layout in a VS Code shell, GitHub Dark theme | Accepted (icons amended by 0079) |
| 0011 | Study-agnostic variable catalog | Accepted (extended by 0019; external table superseded by 0046) |
| 0012 | Simple guided statistics in-app (supersedes QC-only dashboard) | Accepted |
| 0013 | Source adapters with one internal contract; Open mode; identity policy | Accepted (§3 attach location superseded by 0027) |
| 0014 | Source and derived roots (amends R1) | Accepted (amended by 0021; partially superseded by 0029, 0030 and 0044) |
| 0015 | Segmentation sets per item | Accepted |
| 0016 | Tasks and plugins: one contract, builtin and external runtimes | Accepted (amended by 0018; DICOM execution in §3 partially superseded by 0035) |
| 0017 | DICOM converter as a task; metadata analyzers as separate, composable tasks | Accepted (amended by 0020, 0026) |
| 0018 | First-party plugin platform and Plugin Library | Accepted (extended by 0067) |
| 0019 | Neutral projects, study packs, view-only links | Accepted |
| 0020 | `metadata.jsonl` belongs to the converter; plugin data lives in layers | Accepted (amended by 0026) |
| 0021 | CT tools without a project; workspace tasks; the converter overlay | Accepted (write-once clause partially superseded by 0029) |
| 0022 | Shared event store; Curation & QC and Labeling table as plugins | Accepted (amended by 0026) |
| 0023 | Decouple literal VS Code/GitHub signals from the shell's visual identity | Accepted (scope clause on title-bar toggles and the active indicator superseded by 0028, and for shell surfaces by 0078; blue-only-for-interaction amended by 0083) |
| 0024 | Open mode shows images only (segmentations by attach); nnU-Net naming moves to the nnU-Net plugin | Accepted (amended by 0027) |
| 0025 | A JSONL whole-project export; reconstructed sidecars for `metadata-v1` imports | Accepted (amended by 0026) |
| 0026 | Phase selection is native to the app, not a curation decision | Accepted (Explorer editing clause superseded by 0031; §1 header control superseded by 0055 and 0082) |
| 0027 | Open mode: attach a segmentation from anywhere under the shared folders; it travels into the import | Accepted (§3 partially superseded by 0036) |
| 0028 | One "Layout" menu in the title bar; a neutral active indicator | Accepted (§2–3 superseded by 0078) |
| 0029 | Explicit scan recycling with full audit metadata | Accepted (partially supersedes 0014 and 0021 for CUR-16; restore and permanent delete superseded by 0058; scope extended by 0062) |
| 0030 | Dataset-local projects with a lightweight global workspace | Accepted (partially supersedes 0002 and 0014) |
| 0031 | Explorer phases are read-only indicators | Accepted (partially supersedes 0026) |
| 0032 | nnU-Net v2 inference as a partitioned external segmentation task | Superseded by 0033 |
| 0033 | Supervised segmentation jobs and approved GPU allocation | Superseded by 0034 |
| 0034 | Capability-based segmentation runtimes without administrator access | Accepted (§5 admission criterion superseded by 0039) |
| 0035 | Durable DICOM source operations and verified resume | Accepted (§5 whole-run input pin superseded by 0042; host admission superseded by 0047 for the pool lease; §8 partially superseded by 0077) |
| 0036 | Folder-per-case import, mask path templates and mask sets | Accepted (partially supersedes 0027 §3) |
| 0037 | Manual segmentation import and soft removal | Accepted (§5 management location superseded by 0038) |
| 0038 | Individual segmentation label removal and management panel | Accepted (extends 0015/0036; supersedes 0037 §5 management location; §5 superseded by 0080) |
| 0039 | GPU admission by available memory | Accepted (partially supersedes 0034) |
| 0040 | Batched DICOM source operations | Accepted (extends 0035) |
| 0041 | CTFlow: a domain command console over the existing task services | Accepted |
| 0042 | Standalone DICOM converter package with per-unit input pinning | Accepted (supersedes 0035 §5 whole-run input pin) |
| 0043 | Three deployment options: native, container, HPC | Accepted (supersedes 0007's rejection of native installs; superseded in part by 0051) |
| 0044 | Projectless conversions write to a destination folder the user chooses | Accepted (partially supersedes 0002/0014 for that folder) |
| 0045 | Cohort dashboard: read-only imaging metadata by category; editable data in separate sections | Accepted (amended by 0046) |
| 0046 | Clinical data and label tables are edited in Cohort, on the labeling engine | Accepted (partially supersedes 0011 for external tables) |
| 0047 | DICOM conversion runs outside the host allocation pool (interim, to be redesigned) | Accepted (partially supersedes 0035) |
| 0048 | Agent interface over CTFlow: MCP client, agent origin, zones | Accepted (extends 0041; §2 amended by 0081 and 0084) |
| 0049 | Timeline events are label table rows at an `event` level, dated in days from an anchor | Accepted (extends 0046) |
| 0050 | The VOI extractor takes sides from patient coordinates and previews boxes before cropping | Accepted (extends 0014, 0016) |
| 0051 | Native conda is the only production deployment; the image is for tests and local Docker; udocker is removed | Accepted (supersedes 0007; partially supersedes 0043) |
| 0052 | Source operations: one record owner, flows in their own modules | Accepted (extends 0035) |
| 0053 | SLURM v2: several jobs at once, job arrays and a sandbox on compute nodes | Proposed (extends 0034) |
| 0054 | Electron: which backend the desktop app starts on each operating system | Accepted (amends 0001) |
| 0055 | Phase selection is one drop-down, not one button per phase | Accepted (partially supersedes 0026; its place superseded by 0082) |
| 0056 | "Accept guess" also accepts the imported phase_guess | Accepted (extends 0026) |
| 0057 | Scans are grouped by DICOM exam and series, for display only | Accepted (extends 0011; §6 amended by 0082) |
| 0058 | Recycle bin panel: restore and permanent delete | Accepted (partially supersedes 0029) |
| 0059 | Derived tumor regions as a task plugin; combined runs and label pairs for analysis | Accepted (extends 0006, 0015, 0016) |
| 0060 | The dashboard and analyses read analysis tables, not radiomics runs | Accepted (extends 0009, 0012, 0016; §5 run-view paths superseded by 0077) |
| 0061 | The VOI extractor measures lesions and writes the training contract | Accepted (extends 0050, 0060) |
| 0062 | Recycle an individual VOI | Accepted (extends 0029 and 0058) |
| 0063 | Running Radiology Workbench as a SLURM job with validated compute profiles | Accepted (amends 0004 for the app job, 0034, 0043, 0051; §2 and §4 superseded in part by 0065; §7 and §9 amended by 0066, proposed; transport of §5 open) |
| 0064 | Storage locations: one registry for local directories and managed HPC workspaces | Accepted (extends 0005, 0014, 0030) |
| 0065 | One settings file and a per-installation session code for the app job | Accepted (supersedes 0063 §2 settings and §4 code lifetime; amends R2) |
| 0066 | CPU-heavy builtin tasks as their own scheduler jobs | Proposed (amends 0063 §7, §9) |
| 0067 | Medical imaging research platform as an incrementally modular monolith | Accepted (direction; extends 0018, 0019) |
| 0068 | Artifact revisions, review validity and scientific provenance, added beside existing identifiers | Accepted (direction; record formats Proposed for Wave 1) |
| 0069 | Keep the working execution mechanisms; converge on contracts, not on one runtime | Accepted (direction; extends 0016, 0034) |
| 0070 | Workspace trust profiles and a browser request guard | Accepted (amends 0004; amended by 0074; §6 amended by 0081 and 0084) |
| 0071 | Plugin settings from the manifest, extension details and a per-project switch | Accepted (extends 0067; raises PLG-10 to M) |
| 0072 | Anchored comments, threads and several observers in review | Accepted (extends 0068) |
| 0073 | Content Security Policy and framing | Accepted (extends 0070; amended by 0075) |
| 0074 | Collaborative laboratory server profile | Accepted (amends 0070 §4) |
| 0075 | Inline styles under the Content Security Policy | Accepted (amends 0073 §1) |
| 0076 | A run may use every GPU of the server | Accepted (amends the GPU maximum of 0033 §3 and Wave 5 step 10) |
| 0077 | Retire endpoints without a caller | Accepted (partially supersedes 0035 §8 and 0060 §5) |
| 0078 | Islands identity | Accepted (supersedes 0028 §2–3 and the 0023 scope clause for shell surfaces; §2 amended by 0083) |
| 0079 | Own icons for navigation and viewer tools | Accepted (amends the icon choice of 0008 and 0010; takes up the icon redraw 0023 deferred) |
| 0080 | Side pane anatomy and the Inspector section rail | Accepted (refines 0010 and 0078; supersedes 0038 §5) |
| 0081 | Visual review tools for agents, for named projects only | Accepted (amends 0048 §2 and 0070 §6) |
| 0082 | The case header navigates; phase is a review task in the Inspector | Accepted (supersedes the control's place in 0026 §1 and 0055; amends 0057 §6; retires PHS-10) |
| 0083 | An accent mark on the open pane | Accepted (amends 0078 §2 and 0023) |
| 0084 | Case names for agents, for named projects only | Accepted (amends 0048 §2 and 0070 §6) |

