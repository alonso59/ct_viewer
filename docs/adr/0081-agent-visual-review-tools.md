# ADR-0081 Visual review tools for agents, for named projects only
Status: Accepted (owner 2026-12-26) · Date: 2026-12-23
Amends: ADR-0048 §2 (what the MCP server may hold and need), ADR-0070 §6 (images only, under §1 below) · Closes: owner decision O-7 (PLATFORM.md)

**Context.** `rw-mcp` returns text only, so an agent can run a segmentation but cannot look at the result. Two tools were written and kept uncommitted: `ctflow_slices` returns CT montages with and without the mask, `ctflow_mask_qc` measures components, cavities and contact with the volume edge and shows where they are. Both return patient-level images to the MCP client, and the server cannot know whether that client sends them to a hosted model. ADR-0070 §6 forbids sending patient-level images to external AI services without exception, and O-7 held the tools back until an ADR and a patient-data rule existed.

**Decision.**
1. **Patient-data rule.** Image tools may be enabled for a project only when one of these holds:
   - the client's model runs on this host, so nothing leaves it; or
   - every image in the project is public, or its data agreement allows sending it to the service the client uses.

   De-identified data under a data agreement counts as patient data unless that agreement allows it. The owner decides per project; an agent never does. This is the only exception to ADR-0070 §6: it covers images, not metadata or identifiable records.
2. **Off by default, enabled by project.** The tools exist only when the server is started with `--images PROJECT[,PROJECT]`. Without it they are not listed and a call is refused. A call for a project that was not named is refused before any image is read. There is no "all projects" form.
3. **Read-only aid.** The tools read volumes over the API with the same session credential as every other call. They write no decision and no mask. A montage samples the volume; the reviewer decides.
4. **The server stays standard library.** Rendering runs in a separate process with an imaging Python. Volumes are downloaded to a private temporary folder for one call and removed when it ends.
5. **Same picture as the app.** Montages use the viewer's default radiological layout (patient right on image left) and its slice numbers, starting at 1.

**Consequences.**
- \+ An agent can check a segmentation on public or approved data, or with a local model; every other project keeps ADR-0070 §6 as it was.
- − The rule is advisory where it matters most: the server enforces which projects are named, not where the client sends the images.
- − Rendering and mask measurements live in a script, not in the backend, which ADR-0048 otherwise avoids. They move to the backend if the GUI ever needs them.
- − Every call downloads the volume again. On the same host this costs seconds.
- − A process killed outright (SIGKILL) during a call leaves that call's volumes in its private temporary folder. A normal stop removes them.

**Rejected.** An on/off switch for all projects (one flag would expose patient projects next to public ones). Detecting the client's model (MCP does not say). Blurring or cropping as anonymisation (a CT montage stays patient-level data). Keeping volumes for the session (patient images stay on disk when the process is killed).
