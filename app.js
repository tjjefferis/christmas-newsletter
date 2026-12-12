/* ==========================================================================
   Christmas Newsletter App + Integrated Local Studio
   - On GitHub Pages: renders cleanly in read-only Visitor Mode
   - On Localhost (studio.py): unlocks live inline editing, photo uploads,
     folder syncing, and one-click GitHub publishing.
   ========================================================================== */

(() => {
  "use strict";

  const state = {
    data: null,
    isLocalStudio: false,
    editMode: false,
    studioInfo: null,
    saveTimer: null,
    isDirty: false,
    isSaving: false,
    lightboxItems: [],
    lightboxIndex: 0,
    scrollObserver: null,
  };

  const els = {
    studioBar: document.getElementById("studio-bar"),
    studioStatusDot: document.getElementById("studio-status-dot"),
    studioSaveStatus: document.getElementById("studio-save-status"),
    studioProgress: document.getElementById("studio-progress"),
    btnModeEdit: document.getElementById("btn-mode-edit"),
    btnModePreview: document.getElementById("btn-mode-preview"),
    btnSyncFolders: document.getElementById("btn-sync-folders"),
    btnOpenPhotos: document.getElementById("btn-open-photos"),
    btnCopyLink: document.getElementById("btn-copy-link"),
    btnPublish: document.getElementById("btn-publish"),

    btnSnowToggle: document.getElementById("btn-snow-toggle"),
    snowCanvas: document.getElementById("snow-canvas"),

    editionDisplay: document.getElementById("edition-display"),
    yearDisplay: document.getElementById("year-display"),
    titleDisplay: document.getElementById("title-display"),
    subtitleDisplay: document.getElementById("subtitle-display"),
    heroEditorFields: document.getElementById("hero-editor-fields"),
    inputEdition: document.getElementById("input-edition"),
    inputYear: document.getElementById("input-year"),
    inputTitle: document.getElementById("input-title"),
    inputSubtitle: document.getElementById("input-subtitle"),

    heroPhotoSection: document.getElementById("hero-photo-section"),

    introView: document.getElementById("intro-view"),
    introEditor: document.getElementById("intro-editor"),
    introHeadingDisplay: document.getElementById("intro-heading-display"),
    introTextDisplay: document.getElementById("intro-text-display"),
    inputIntroHeading: document.getElementById("input-intro-heading"),
    inputIntroText: document.getElementById("input-intro-text"),

    monthNavList: document.getElementById("month-nav-list"),
    monthsContainer: document.getElementById("months-container"),

    signoffView: document.getElementById("signoff-view"),
    signoffEditor: document.getElementById("signoff-editor"),
    signoffHeadingDisplay: document.getElementById("signoff-heading-display"),
    signoffTextDisplay: document.getElementById("signoff-text-display"),
    signoffSignatureDisplay: document.getElementById("signoff-signature-display"),
    inputSignoffHeading: document.getElementById("input-signoff-heading"),
    inputSignoffText: document.getElementById("input-signoff-text"),
    inputSignoffSignature: document.getElementById("input-signoff-signature"),

    footerCopy: document.getElementById("footer-copy"),

    lightbox: document.getElementById("lightbox"),
    lightboxImg: document.getElementById("lightbox-img"),
    lightboxMonth: document.getElementById("lightbox-month"),
    lightboxCaption: document.getElementById("lightbox-caption"),
    lightboxCounter: document.getElementById("lightbox-counter"),
    lightboxClose: document.getElementById("lightbox-close"),
    lightboxPrev: document.getElementById("lightbox-prev"),
    lightboxNext: document.getElementById("lightbox-next"),

    toastContainer: document.getElementById("toast-container"),
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderParagraphs(text) {
    const clean = String(text || "").trim();
    if (!clean) return "";
    return clean
      .split(/\n{2,}/)
      .map((para) => `<p>${escapeHtml(para.trim()).replace(/\n/g, "<br>")}</p>`)
      .join("");
  }

  function monthHasContent(month) {
    return Boolean(
      (month.headline && month.headline.trim()) ||
        (month.location && month.location.trim()) ||
        (month.story && month.story.trim()) ||
        (month.photos && month.photos.length > 0)
    );
  }

  function showToast(message, { isError = false, linkUrl = "", linkLabel = "", duration = 4200 } = {}) {
    const toast = document.createElement("div");
    toast.className = `toast${isError ? " error" : ""}`;
    toast.innerHTML = escapeHtml(message);
    if (linkUrl) {
      const a = document.createElement("a");
      a.href = linkUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = linkLabel || "Open";
      toast.appendChild(a);
    }
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s ease";
      setTimeout(() => toast.remove(), 260);
    }, duration);
  }

  function autoResizeTextarea(textarea) {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(92, textarea.scrollHeight)}px`;
  }

  function setSaveIndicator(status, label) {
    if (!state.isLocalStudio) return;
    els.studioStatusDot.classList.remove("unsaved", "saving");
    if (status === "unsaved") els.studioStatusDot.classList.add("unsaved");
    if (status === "saving") els.studioStatusDot.classList.add("saving");
    els.studioSaveStatus.textContent = label;
  }

  function updateProgressSummary() {
    if (!state.isLocalStudio || !state.data) return;
    const filledMonths = state.data.months.filter(monthHasContent).length;
    const totalPhotos =
      state.data.months.reduce((sum, m) => sum + (m.photos ? m.photos.length : 0), 0) +
      (state.data.heroPhoto ? 1 : 0);
    els.studioProgress.textContent = `${filledMonths}/12 months · ${totalPhotos} photo${totalPhotos === 1 ? "" : "s"}`;
  }

  /* ------------------------------------------------------------------------
     API Calls (Local Studio Only)
     ------------------------------------------------------------------------ */
  async function detectLocalStudio() {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) return false;
      const info = await res.json();
      if (info && info.local) {
        state.isLocalStudio = true;
        state.studioInfo = info;
        state.editMode = true;
        return true;
      }
    } catch (_) {
      // Expected on static GitHub Pages hosting
    }
    return false;
  }

  async function loadNewsletter() {
    const url = state.isLocalStudio ? "/api/newsletter" : `data/newsletter.json?v=${Date.now()}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load newsletter data.");
    state.data = await res.json();
  }

  function scheduleSave() {
    if (!state.isLocalStudio) return;
    state.isDirty = true;
    setSaveIndicator("unsaved", "Unsaved changes...");
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      saveNewsletter();
    }, 850);
  }

  async function saveNewsletter({ silent = true } = {}) {
    if (!state.isLocalStudio || !state.data) return true;
    clearTimeout(state.saveTimer);
    state.isSaving = true;
    setSaveIndicator("saving", "Saving...");

    try {
      const res = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.data),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        throw new Error(result.error || "Save failed");
      }
      state.isDirty = false;
      setSaveIndicator("saved", `Saved at ${result.savedAt}`);
      updateProgressSummary();
      if (!silent) showToast("Draft saved locally.");
      return true;
    } catch (err) {
      setSaveIndicator("unsaved", "Save error");
      showToast(`Could not save: ${err.message}`, { isError: true });
      return false;
    } finally {
      state.isSaving = false;
    }
  }

  async function uploadPhotoFile(targetSlug, file) {
    const endpoint = `/api/upload?target=${encodeURIComponent(targetSlug)}&filename=${encodeURIComponent(file.name)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    const result = await res.json();
    if (!res.ok || !result.ok) {
      throw new Error(result.error || `Failed to upload ${file.name}`);
    }
    return result.photo;
  }

  async function deletePhotoOnDisk(src) {
    try {
      await fetch("/api/delete-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ src }),
      });
    } catch (_) {
      // Non-fatal
    }
  }

  async function syncFolders() {
    if (!state.isLocalStudio) return;
    if (state.isDirty) await saveNewsletter();

    els.btnSyncFolders.disabled = true;
    els.btnSyncFolders.textContent = "Syncing...";
    try {
      const res = await fetch("/api/sync-folders", { method: "POST" });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error(result.error || "Sync failed");
      state.data = result.newsletter;
      renderAll();
      if (result.addedCount > 0) {
        showToast(`Added ${result.addedCount} new photo${result.addedCount === 1 ? "" : "s"} from your folders!`);
      } else {
        showToast("All photo folders are already in sync.");
      }
    } catch (err) {
      showToast(`Sync failed: ${err.message}`, { isError: true });
    } finally {
      els.btnSyncFolders.disabled = false;
      els.btnSyncFolders.textContent = "Sync Folders";
    }
  }

  async function openPhotosFolder(target = "") {
    if (!state.isLocalStudio) return;
    try {
      await fetch("/api/open-photos-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
    } catch (_) {
      showToast("Could not open Finder folder.", { isError: true });
    }
  }

  async function publishToGitHub() {
    if (!state.isLocalStudio) return;
    const saved = await saveNewsletter();
    if (!saved) return;

    els.btnPublish.disabled = true;
    els.btnPublish.textContent = "Publishing...";
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        throw new Error(result.error || "Publish failed");
      }
      state.studioInfo = { ...state.studioInfo, ...result };
      updateStudioHeaderLinks();
      showToast(result.message || "Published to GitHub!", {
        linkUrl: result.pagesUrl || "",
        linkLabel: result.pagesUrl ? "Open Live Site →" : "",
        duration: 7000,
      });
    } catch (err) {
      showToast(`Publish error: ${err.message}`, { isError: true, duration: 6000 });
    } finally {
      els.btnPublish.disabled = false;
      els.btnPublish.textContent = "Publish to GitHub";
    }
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */
  function updateStudioHeaderLinks() {
    if (!state.isLocalStudio) return;
    if (state.studioInfo && state.studioInfo.pagesUrl) {
      els.btnCopyLink.classList.remove("hidden");
    }
  }

  function renderMasthead() {
    const d = state.data;
    document.title = `${d.title || "Christmas Newsletter"} · ${d.year || "2026"}`;

    els.editionDisplay.textContent = d.editionLabel || "The Annual Edition";
    els.yearDisplay.textContent = d.year || "2026";
    els.titleDisplay.textContent = d.title || "Our Year in Review";
    els.subtitleDisplay.textContent = d.subtitle || "";
    els.subtitleDisplay.classList.toggle("hidden", !d.subtitle);

    els.introHeadingDisplay.textContent = d.introHeading || "";
    els.introTextDisplay.innerHTML = renderParagraphs(d.introText);

    els.signoffHeadingDisplay.textContent = d.signOffHeading || "";
    els.signoffTextDisplay.innerHTML = renderParagraphs(d.signOffText);
    els.signoffSignatureDisplay.textContent = d.signOffSignature || "";

    els.footerCopy.textContent = `${d.title || "Christmas Newsletter"} · ${d.year || "2026"}`;

    if (state.editMode) {
      els.heroEditorFields.classList.remove("hidden");
      els.introView.classList.add("hidden");
      els.introEditor.classList.remove("hidden");
      els.signoffView.classList.add("hidden");
      els.signoffEditor.classList.remove("hidden");

      els.inputEdition.value = d.editionLabel || "";
      els.inputYear.value = d.year || "";
      els.inputTitle.value = d.title || "";
      els.inputSubtitle.value = d.subtitle || "";
      els.inputIntroHeading.value = d.introHeading || "";
      els.inputIntroText.value = d.introText || "";
      els.inputSignoffHeading.value = d.signOffHeading || "";
      els.inputSignoffText.value = d.signOffText || "";
      els.inputSignoffSignature.value = d.signOffSignature || "";

      autoResizeTextarea(els.inputIntroText);
      autoResizeTextarea(els.inputSignoffText);
    } else {
      els.heroEditorFields.classList.add("hidden");
      els.introView.classList.remove("hidden");
      els.introEditor.classList.add("hidden");
      els.signoffView.classList.remove("hidden");
      els.signoffEditor.classList.add("hidden");
    }

    renderHeroPhoto();
  }

  function renderHeroPhoto() {
    const hero = state.data.heroPhoto;
    els.heroPhotoSection.innerHTML = "";

    if (hero && hero.src) {
      const frame = document.createElement("figure");
      frame.className = "hero-photo-frame";

      const img = document.createElement("img");
      img.src = hero.src;
      img.alt = hero.caption || "Family cover photo";
      img.addEventListener("click", () => openLightboxBySrc(hero.src));
      frame.appendChild(img);

      if (state.editMode) {
        const capInput = document.createElement("input");
        capInput.type = "text";
        capInput.className = "photo-caption-input";
        capInput.placeholder = "Add a cover photo caption (optional)...";
        capInput.value = hero.caption || "";
        capInput.addEventListener("input", () => {
          state.data.heroPhoto.caption = capInput.value;
          scheduleSave();
        });
        frame.appendChild(capInput);

        const controls = document.createElement("div");
        controls.className = "hero-photo-controls";

        const replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        replaceBtn.className = "mini-btn";
        replaceBtn.textContent = "Replace Cover Photo";
        replaceBtn.addEventListener("click", () => triggerHeroUpload());

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "mini-btn danger";
        removeBtn.textContent = "Remove Cover Photo";
        removeBtn.addEventListener("click", async () => {
          const oldSrc = state.data.heroPhoto.src;
          state.data.heroPhoto = null;
          await deletePhotoOnDisk(oldSrc);
          renderHeroPhoto();
          rebuildLightboxItems();
          saveNewsletter();
        });

        controls.appendChild(replaceBtn);
        controls.appendChild(removeBtn);
        frame.appendChild(controls);
      } else if (hero.caption && hero.caption.trim()) {
        const cap = document.createElement("figcaption");
        cap.className = "hero-photo-caption";
        cap.textContent = hero.caption;
        frame.appendChild(cap);
      }

      els.heroPhotoSection.appendChild(frame);
    } else if (state.editMode) {
      const dz = document.createElement("div");
      dz.className = "hero-dropzone";
      dz.innerHTML = `<strong>Add an Optional Family Cover Photo</strong><br>Drop an image here or click to choose (JPG, PNG, WebP, HEIC)`;
      dz.addEventListener("click", () => triggerHeroUpload());
      attachDropHandlers(dz, async (files) => {
        if (files.length > 0) await handleHeroFile(files[0]);
      });
      els.heroPhotoSection.appendChild(dz);
    }
  }

  function triggerHeroUpload() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,.heic,.heif";
    input.addEventListener("change", async () => {
      if (input.files && input.files.length > 0) {
        await handleHeroFile(input.files[0]);
      }
    });
    input.click();
  }

  async function handleHeroFile(file) {
    showToast(`Uploading cover photo (${file.name})...`);
    try {
      const oldSrc = state.data.heroPhoto ? state.data.heroPhoto.src : null;
      const photo = await uploadPhotoFile("hero", file);
      state.data.heroPhoto = photo;
      if (oldSrc) await deletePhotoOnDisk(oldSrc);
      renderHeroPhoto();
      rebuildLightboxItems();
      await saveNewsletter();
      showToast("Cover photo updated!");
    } catch (err) {
      showToast(err.message, { isError: true });
    }
  }

  function renderMonthRibbon() {
    els.monthNavList.innerHTML = "";
    state.data.months.forEach((month) => {
      const populated = monthHasContent(month);
      const a = document.createElement("a");
      a.href = `#month-${month.id}`;
      a.className = "month-pill";
      a.dataset.monthId = month.id;
      if (populated) a.classList.add("has-content");
      if (!state.editMode && !populated) a.classList.add("empty-visitor");

      a.innerHTML = `<span>${escapeHtml(month.name.slice(0, 3))}</span><span class="month-pill-dot" aria-hidden="true"></span>`;
      els.monthNavList.appendChild(a);
    });
  }

  function renderMonths() {
    els.monthsContainer.innerHTML = "";
    const months = state.data.months;
    const populatedMonths = months.filter(monthHasContent);

    if (!state.editMode && populatedMonths.length === 0) {
      const emptyCard = document.createElement("section");
      emptyCard.className = "empty-newsletter-card";
      emptyCard.innerHTML = `
        <h2>Season's Greetings</h2>
        <p>This year's monthly stories and photo memories are being gathered right now. Check back soon to scroll through our ${escapeHtml(state.data.year || "2026")} highlights!</p>
      `;
      els.monthsContainer.appendChild(emptyCard);
      return;
    }

    months.forEach((month, monthIdx) => {
      if (!state.editMode && !monthHasContent(month)) return;

      const section = document.createElement("article");
      section.className = "month-chapter";
      section.id = `month-${month.id}`;
      section.dataset.monthId = month.id;

      // Chapter Header
      const header = document.createElement("div");
      header.className = "month-header";

      const headerLeft = document.createElement("div");
      headerLeft.className = "month-header-left";
      headerLeft.innerHTML = `
        <span class="month-index">Chapter ${escapeHtml(month.roman || month.number)} · ${escapeHtml(month.number)} / 12</span>
        <h2 class="month-name">${escapeHtml(month.name)}</h2>
      `;

      if (!state.editMode && month.headline && month.headline.trim()) {
        const hl = document.createElement("p");
        hl.className = "month-headline";
        hl.textContent = month.headline.trim();
        headerLeft.appendChild(hl);
      }
      header.appendChild(headerLeft);

      if (!state.editMode && month.location && month.location.trim()) {
        const badge = document.createElement("span");
        badge.className = "month-location-badge";
        badge.textContent = month.location.trim();
        header.appendChild(badge);
      }

      if (state.editMode) {
        const tools = document.createElement("div");
        tools.className = "month-edit-toolbar";
        const folderBtn = document.createElement("button");
        folderBtn.type = "button";
        folderBtn.className = "mini-btn";
        folderBtn.textContent = `Open ${month.name} Folder`;
        folderBtn.addEventListener("click", () => openPhotosFolder(month.id));
        tools.appendChild(folderBtn);
        header.appendChild(tools);
      }

      section.appendChild(header);

      // Edit Mode Inputs vs Visitor Story
      if (state.editMode) {
        const editFields = document.createElement("div");
        editFields.className = "month-edit-fields";

        const row = document.createElement("div");
        row.className = "editor-grid-2";

        const headlineGroup = document.createElement("label");
        headlineGroup.className = "field-group";
        headlineGroup.innerHTML = `<span>Month Headline (optional)</span>`;
        const headlineInput = document.createElement("input");
        headlineInput.type = "text";
        headlineInput.placeholder = `e.g. Winter walks & new adventures`;
        headlineInput.value = month.headline || "";
        headlineInput.addEventListener("input", () => {
          month.headline = headlineInput.value;
          updateMonthPillState(month);
          scheduleSave();
        });
        headlineGroup.appendChild(headlineInput);

        const locGroup = document.createElement("label");
        locGroup.className = "field-group";
        locGroup.innerHTML = `<span>Place / Highlight Tag (optional)</span>`;
        const locInput = document.createElement("input");
        locInput.type = "text";
        locInput.placeholder = `e.g. Lake District · Family Weekend`;
        locInput.value = month.location || "";
        locInput.addEventListener("input", () => {
          month.location = locInput.value;
          updateMonthPillState(month);
          scheduleSave();
        });
        locGroup.appendChild(locInput);

        row.appendChild(headlineGroup);
        row.appendChild(locGroup);
        editFields.appendChild(row);

        const storyGroup = document.createElement("label");
        storyGroup.className = "field-group";
        storyGroup.innerHTML = `<span>What happened in ${escapeHtml(month.name)}?</span>`;
        const storyArea = document.createElement("textarea");
        storyArea.rows = 4;
        storyArea.placeholder = `Write your ${month.name} update here... (Use blank lines for new paragraphs)`;
        storyArea.value = month.story || "";
        storyArea.addEventListener("input", () => {
          month.story = storyArea.value;
          autoResizeTextarea(storyArea);
          updateMonthPillState(month);
          scheduleSave();
        });
        storyGroup.appendChild(storyArea);
        editFields.appendChild(storyGroup);

        section.appendChild(editFields);
        requestAnimationFrame(() => autoResizeTextarea(storyArea));
      } else if (month.story && month.story.trim()) {
        const storyEl = document.createElement("div");
        storyEl.className = "month-story";
        storyEl.innerHTML = renderParagraphs(month.story);
        section.appendChild(storyEl);
      }

      // Photo Gallery
      const photos = month.photos || [];
      if (photos.length > 0) {
        const gallery = document.createElement("div");
        const countClass =
          photos.length === 1
            ? "count-1"
            : photos.length === 2
              ? "count-2"
              : photos.length === 3
                ? "count-3"
                : "count-many";
        gallery.className = `photo-gallery ${countClass}`;

        photos.forEach((photo, photoIdx) => {
          const card = document.createElement("figure");
          card.className = "photo-card";

          const thumbWrap = document.createElement("div");
          thumbWrap.className = "photo-thumb-wrap";

          const img = document.createElement("img");
          img.src = photo.src;
          img.alt = photo.caption || `${month.name} photo ${photoIdx + 1}`;
          img.loading = "lazy";
          img.addEventListener("click", () => openLightboxBySrc(photo.src));
          thumbWrap.appendChild(img);

          if (state.editMode) {
            const overlay = document.createElement("div");
            overlay.className = "photo-edit-actions";

            if (photoIdx > 0) {
              const leftBtn = document.createElement("button");
              leftBtn.type = "button";
              leftBtn.className = "photo-icon-btn";
              leftBtn.title = "Move photo earlier";
              leftBtn.textContent = "←";
              leftBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                movePhoto(monthIdx, photoIdx, -1);
              });
              overlay.appendChild(leftBtn);
            }

            if (photoIdx < photos.length - 1) {
              const rightBtn = document.createElement("button");
              rightBtn.type = "button";
              rightBtn.className = "photo-icon-btn";
              rightBtn.title = "Move photo later";
              rightBtn.textContent = "→";
              rightBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                movePhoto(monthIdx, photoIdx, 1);
              });
              overlay.appendChild(rightBtn);
            }

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "photo-icon-btn delete";
            delBtn.title = "Delete photo";
            delBtn.textContent = "×";
            delBtn.addEventListener("click", async (e) => {
              e.stopPropagation();
              await removeMonthPhoto(monthIdx, photoIdx);
            });
            overlay.appendChild(delBtn);

            thumbWrap.appendChild(overlay);
          }

          card.appendChild(thumbWrap);

          if (state.editMode) {
            const capInput = document.createElement("input");
            capInput.type = "text";
            capInput.className = "photo-caption-input";
            capInput.placeholder = "Add a caption...";
            capInput.value = photo.caption || "";
            capInput.addEventListener("input", () => {
              photo.caption = capInput.value;
              rebuildLightboxItems();
              scheduleSave();
            });
            card.appendChild(capInput);
          } else if (photo.caption && photo.caption.trim()) {
            const cap = document.createElement("figcaption");
            cap.className = "photo-caption";
            cap.textContent = photo.caption.trim();
            card.appendChild(cap);
          }

          gallery.appendChild(card);
        });

        section.appendChild(gallery);
      }

      // Edit Mode Photo Dropzone
      if (state.editMode) {
        const dropzone = document.createElement("div");
        dropzone.className = "photo-dropzone";
        dropzone.innerHTML = `
          <div class="photo-dropzone-title">+ Add Photos for ${escapeHtml(month.name)}</div>
          <div class="photo-dropzone-sub">Drag &amp; drop photos here, or click to select from your Mac (JPG, PNG, WebP, HEIC — auto-optimized for web)</div>
        `;
        dropzone.addEventListener("click", () => triggerMonthUpload(monthIdx));
        attachDropHandlers(dropzone, async (files) => {
          await handleMonthFiles(monthIdx, files);
        });
        section.appendChild(dropzone);
      }

      els.monthsContainer.appendChild(section);
    });

    setupScrollSpy();
  }

  function updateMonthPillState(month) {
    const pill = els.monthNavList.querySelector(`[data-month-id="${month.id}"]`);
    if (pill) {
      pill.classList.toggle("has-content", monthHasContent(month));
    }
    updateProgressSummary();
  }

  function attachDropHandlers(element, onFiles) {
    ["dragenter", "dragover"].forEach((evtName) => {
      element.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        element.classList.add("drag-over");
      });
    });

    ["dragleave", "drop"].forEach((evtName) => {
      element.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        element.classList.remove("drag-over");
      });
    });

    element.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer.files || []).filter(
        (f) => f.type.startsWith("image/") || /\.(heic|heif|jpg|jpeg|png|webp|gif)$/i.test(f.name)
      );
      if (files.length > 0) onFiles(files);
    });
  }

  function triggerMonthUpload(monthIdx) {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "image/*,.heic,.heif";
    input.addEventListener("change", async () => {
      const files = Array.from(input.files || []);
      if (files.length > 0) await handleMonthFiles(monthIdx, files);
    });
    input.click();
  }

  async function handleMonthFiles(monthIdx, files) {
    const month = state.data.months[monthIdx];
    showToast(`Uploading ${files.length} photo${files.length === 1 ? "" : "s"} to ${month.name}...`);

    let uploaded = 0;
    for (const file of files) {
      try {
        const photo = await uploadPhotoFile(month.id, file);
        month.photos.push(photo);
        uploaded += 1;
      } catch (err) {
        showToast(`Failed on ${file.name}: ${err.message}`, { isError: true });
      }
    }

    if (uploaded > 0) {
      renderMonths();
      renderMonthRibbon();
      rebuildLightboxItems();
      await saveNewsletter();
      showToast(`Added ${uploaded} photo${uploaded === 1 ? "" : "s"} to ${month.name}!`);
    }
  }

  function movePhoto(monthIdx, photoIdx, delta) {
    const photos = state.data.months[monthIdx].photos;
    const nextIdx = photoIdx + delta;
    if (nextIdx < 0 || nextIdx >= photos.length) return;
    const [item] = photos.splice(photoIdx, 1);
    photos.splice(nextIdx, 0, item);
    renderMonths();
    rebuildLightboxItems();
    scheduleSave();
  }

  async function removeMonthPhoto(monthIdx, photoIdx) {
    const month = state.data.months[monthIdx];
    const photo = month.photos[photoIdx];
    if (!photo) return;
    if (!window.confirm("Remove this photo from the newsletter and delete its copy from photos/?")) {
      return;
    }
    month.photos.splice(photoIdx, 1);
    await deletePhotoOnDisk(photo.src);
    renderMonths();
    renderMonthRibbon();
    rebuildLightboxItems();
    await saveNewsletter();
    showToast("Photo removed.");
  }

  function renderAll() {
    renderMasthead();
    renderMonthRibbon();
    renderMonths();
    rebuildLightboxItems();
    updateProgressSummary();
  }

  /* ------------------------------------------------------------------------
     Scroll Spy for Sticky Month Ribbon
     ------------------------------------------------------------------------ */
  function setupScrollSpy() {
    if (state.scrollObserver) {
      state.scrollObserver.disconnect();
    }
    const chapters = document.querySelectorAll(".month-chapter");
    if (!chapters.length) return;

    state.scrollObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (!visible.length) return;

        const activeId = visible[0].target.dataset.monthId;
        els.monthNavList.querySelectorAll(".month-pill").forEach((pill) => {
          pill.classList.toggle("active", pill.dataset.monthId === activeId);
        });
      },
      { rootMargin: "-22% 0px -62% 0px", threshold: 0.01 }
    );

    chapters.forEach((chapter) => state.scrollObserver.observe(chapter));
  }

  /* ------------------------------------------------------------------------
     Full-Screen Photo Lightbox
     ------------------------------------------------------------------------ */
  function rebuildLightboxItems() {
    const items = [];
    if (state.data && state.data.heroPhoto && state.data.heroPhoto.src) {
      items.push({
        src: state.data.heroPhoto.src,
        caption: state.data.heroPhoto.caption || "",
        monthLabel: `${state.data.year || "2026"} Cover`,
      });
    }
    if (state.data && state.data.months) {
      state.data.months.forEach((month) => {
        (month.photos || []).forEach((photo) => {
          items.push({
            src: photo.src,
            caption: photo.caption || "",
            monthLabel: `${month.name} ${state.data.year || "2026"}`,
          });
        });
      });
    }
    state.lightboxItems = items;
  }

  function openLightboxBySrc(src) {
    const idx = state.lightboxItems.findIndex((item) => item.src === src);
    if (idx === -1) return;
    state.lightboxIndex = idx;
    updateLightboxView();
    els.lightbox.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function updateLightboxView() {
    const item = state.lightboxItems[state.lightboxIndex];
    if (!item) return;
    els.lightboxImg.src = item.src;
    els.lightboxImg.alt = item.caption || item.monthLabel;
    els.lightboxMonth.textContent = item.monthLabel;
    els.lightboxCaption.textContent = item.caption || "";
    els.lightboxCounter.textContent = `${state.lightboxIndex + 1} of ${state.lightboxItems.length}`;

    const multi = state.lightboxItems.length > 1;
    els.lightboxPrev.classList.toggle("hidden", !multi);
    els.lightboxNext.classList.toggle("hidden", !multi);
  }

  function closeLightbox() {
    els.lightbox.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function stepLightbox(delta) {
    if (state.lightboxItems.length <= 1) return;
    state.lightboxIndex =
      (state.lightboxIndex + delta + state.lightboxItems.length) % state.lightboxItems.length;
    updateLightboxView();
  }

  /* ------------------------------------------------------------------------
     Subtle Canvas Snowfall
     ------------------------------------------------------------------------ */
  function initSnowfall() {
    const canvas = els.snowCanvas;
    const ctx = canvas.getContext("2d");
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const savedPref = localStorage.getItem("christmas-newsletter-snow");
    let enabled = savedPref === null ? !prefersReduced : savedPref === "on";

    let width = 0;
    let height = 0;
    let flakes = [];
    let rafId = null;

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      const count = Math.min(55, Math.max(22, Math.floor(width / 28)));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 2.4 + 0.9,
        vy: Math.random() * 0.65 + 0.25,
        vx: (Math.random() - 0.5) * 0.35,
        alpha: Math.random() * 0.48 + 0.2,
      }));
    }

    function tick() {
      if (!enabled) return;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(f.y * 0.012) * 0.22;
        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * width;
        }
        if (f.x > width + 6) f.x = -6;
        if (f.x < -6) f.x = width + 6;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 253, 249, ${f.alpha})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(tick);
    }

    function applySnowState() {
      document.body.classList.toggle("snow-off", !enabled);
      els.btnSnowToggle.setAttribute("aria-pressed", String(enabled));
      if (enabled) {
        if (!rafId) rafId = requestAnimationFrame(tick);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
        ctx.clearRect(0, 0, width, height);
      }
    }

    els.btnSnowToggle.addEventListener("click", () => {
      enabled = !enabled;
      localStorage.setItem("christmas-newsletter-snow", enabled ? "on" : "off");
      applySnowState();
    });

    window.addEventListener("resize", resize);
    resize();
    applySnowState();
  }

  /* ------------------------------------------------------------------------
     Bind Studio & Global Events
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Lightbox events
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightboxPrev.addEventListener("click", () => stepLightbox(-1));
    els.lightboxNext.addEventListener("click", () => stepLightbox(1));
    els.lightbox.addEventListener("click", (e) => {
      if (e.target === els.lightbox) closeLightbox();
    });

    document.addEventListener("keydown", (e) => {
      if (!els.lightbox.classList.contains("hidden")) {
        if (e.key === "Escape") closeLightbox();
        if (e.key === "ArrowLeft") stepLightbox(-1);
        if (e.key === "ArrowRight") stepLightbox(1);
        return;
      }

      if (state.isLocalStudio && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNewsletter({ silent: false });
      }
    });

    // Studio Header Field Bindings
    const bindField = (input, key, liveDisplayEl = null) => {
      input.addEventListener("input", () => {
        if (!state.data) return;
        state.data[key] = input.value;
        if (liveDisplayEl) liveDisplayEl.textContent = input.value;
        if (input.tagName === "TEXTAREA") autoResizeTextarea(input);
        scheduleSave();
      });
    };

    bindField(els.inputEdition, "editionLabel", els.editionDisplay);
    bindField(els.inputYear, "year", els.yearDisplay);
    bindField(els.inputTitle, "title", els.titleDisplay);
    bindField(els.inputSubtitle, "subtitle", els.subtitleDisplay);
    bindField(els.inputIntroHeading, "introHeading");
    bindField(els.inputIntroText, "introText");
    bindField(els.inputSignoffHeading, "signOffHeading");
    bindField(els.inputSignoffText, "signOffText");
    bindField(els.inputSignoffSignature, "signOffSignature");

    // Studio Toolbar Buttons
    els.btnModeEdit.addEventListener("click", () => {
      if (state.editMode) return;
      state.editMode = true;
      els.btnModeEdit.classList.add("active");
      els.btnModePreview.classList.remove("active");
      renderAll();
    });

    els.btnModePreview.addEventListener("click", async () => {
      if (!state.editMode) return;
      if (state.isDirty) await saveNewsletter();
      state.editMode = false;
      els.btnModePreview.classList.add("active");
      els.btnModeEdit.classList.remove("active");
      renderAll();
    });

    els.btnSyncFolders.addEventListener("click", syncFolders);
    els.btnOpenPhotos.addEventListener("click", () => openPhotosFolder(""));
    els.btnPublish.addEventListener("click", publishToGitHub);

    els.btnCopyLink.addEventListener("click", async () => {
      const url = state.studioInfo && state.studioInfo.pagesUrl;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast(`Copied share link: ${url}`);
      } catch (_) {
        showToast(url);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    initSnowfall();
    bindEvents();

    const isLocal = await detectLocalStudio();
    if (isLocal) {
      document.body.classList.add("has-studio-bar");
      els.studioBar.classList.remove("hidden");
      updateStudioHeaderLinks();
    }

    try {
      await loadNewsletter();
      renderAll();
    } catch (err) {
      els.monthsContainer.innerHTML = `
        <section class="empty-newsletter-card">
          <h2>Unable to load newsletter</h2>
          <p>${escapeHtml(err.message)}</p>
        </section>
      `;
    }
  }

  init();
})();
