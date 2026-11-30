# ADR-0067 Medical imaging research platform as an incrementally modular monolith

Status: Accepted (direction, owner 2026-11-29); implementation steps Proposed per wave; Wave 2 core-boot steps implemented (PLG-11..13, TSK-19) and accepted by the owner 2026-11-29 · Date: 2026-11-29
Extends: ADR-0018 (first-party plugin platform), ADR-0019 (neutral projects, study packs). Reconciles assessment candidates C1 and C3.

**Context.** The 2026-11-27 architecture assessment found a coherent modular monolith with local coupling: the core cannot be imported without the DICOM library, a ccRCC pack is read at import time, and the plugin boundary is declared but not enforced (PLATFORM.md §Traceability, RP1, RP2, P4). The owner approved the product direction: a general-purpose medical imaging research platform for local workstations, laboratory servers and HPC, multimodal, longitudinal, multi-organ and multi-lesion, with an open extension ecosystem as a long-term objective (PLATFORM.md §Direction).

**Decision.**
1. Architecture: one process, one repository, evolved in place into a domain-independent Scientific Core with explicit internal extension contracts. No microservices, Kubernetes, message brokers or distributed databases without a demonstrated requirement and a separate ADR.
2. Core vs extensions follows PLATFORM.md §Classification. ADR-0018 §1 ("every domain tool is a plugin") stands and is confirmed: DICOM conversion, radiomics, nnU-Net and other segmentation methods, VOI extraction, derived regions, analyzers and domain QC are logical extensions. The assessment's proposal to reclassify radiomics and curation as core (its D3/D14 defaults) is rejected.
3. Classification sets logical ownership, not file location. Seams are cut and registrations made explicit before any physical move; no module moves only to obtain directory-level modularity.
4. Study packs become declarative configuration (vocabularies, labels, protocols, review vocabularies, metadata schemas, presets, extension selection). A pack never carries executable code. The core must eventually run without a pack.
5. Extensions: internal, versioned-in-repo contracts with architectural fitness tests now (C3 Option 0). ADR-0018 §2 (first-party only) stays in force until milestone M3; a public SDK, packaged or third-party extensions and any marketplace need their own ADR and the C5 preconditions (ADR-0070).
6. Every persisted identifier, URL and project format stays readable throughout (AP-04, AP-13).

**Consequences.** Characterization tests come before structural steps (`backend/tests/test_platform_characterization.py`: pinned task manifests, zero-plugin import as strict xfail). Waves 2 and 3 own the core-boot and fitness-gate work. ccRCC and PDAC workflows keep working at every step.

**Rejected alternatives.** Thin kernel rewrite (no evidence compels it; high regression risk). Immediate physical extraction of all extensions into packages (cost without an enforced contract). Publishing `api: 1` now (irreversible before the contract is tested).
