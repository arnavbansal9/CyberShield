/**
 * Cyber Shield — Tab 2: Simplified File Integrity Checker
 *
 * Three plain-language actions:
 *  1. Compare two files                 (POST /api/compare)
 *  2. Protect a file, then check later  (POST /api/fingerprint & POST /api/fingerprint/check)
 *  3. Optional website checksum check   (POST /api/checksum)
 *
 * Security notes:
 *  - Only sends same-origin requests; Tab 1 remains completely network-free.
 *  - No localStorage or sessionStorage usage.
 */
(function (global) {
  "use strict";

  const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "";
    if (bytes === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let idx = 0;
    let value = bytes;
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024;
      idx += 1;
    }
    return `${idx === 0 ? value : value.toFixed(1)} ${units[idx]}`;
  }

  function initFileIntegrity() {
    const doc = global.document;
    if (!doc) return;

    const panel = doc.getElementById("panel-integrity");
    if (!panel) return;

    const loadingBox = doc.getElementById("fi-loading");
    const loadingText = doc.getElementById("fi-loading-text");
    const errorBanner = doc.getElementById("fi-error-banner");
    const errorText = doc.getElementById("fi-error-text");
    const errorDismiss = doc.getElementById("fi-error-dismiss");

    // Option 1: Compare two files
    const origDropzone = doc.getElementById("fi-orig-dropzone");
    const origInput = doc.getElementById("fi-orig-input");
    const origMeta = doc.getElementById("fi-orig-meta");
    const checkDropzone = doc.getElementById("fi-check-dropzone");
    const checkInput = doc.getElementById("fi-check-input");
    const checkMeta = doc.getElementById("fi-check-meta");
    const compareBtn = doc.getElementById("fi-compare-btn");
    const compareResult = doc.getElementById("fi-compare-result");
    const compareBanner = doc.getElementById("fi-compare-banner");
    const compareStatus = doc.getElementById("fi-compare-status");
    const compareFpOrig = doc.getElementById("fi-compare-fp-orig");
    const compareFpCand = doc.getElementById("fi-compare-fp-cand");

    // Option 2: Protect & check later
    const protectDropzone = doc.getElementById("fi-protect-dropzone");
    const protectInput = doc.getElementById("fi-protect-input");
    const protectMeta = doc.getElementById("fi-protect-meta");
    const saveFpBtn = doc.getElementById("fi-save-fp-btn");
    const protectSavedNote = doc.getElementById("fi-protect-saved-note");

    const laterFileDropzone = doc.getElementById("fi-later-file-dropzone");
    const laterFileInput = doc.getElementById("fi-later-file-input");
    const laterFileMeta = doc.getElementById("fi-later-file-meta");
    const laterFpDropzone = doc.getElementById("fi-later-fp-dropzone");
    const laterFpInput = doc.getElementById("fi-later-fp-input");
    const laterFpMeta = doc.getElementById("fi-later-fp-meta");
    const laterCheckBtn = doc.getElementById("fi-later-check-btn");
    const laterResult = doc.getElementById("fi-later-result");
    const laterBanner = doc.getElementById("fi-later-banner");
    const laterStatus = doc.getElementById("fi-later-status");
    const laterFpExpected = doc.getElementById("fi-later-fp-expected");
    const laterFpActual = doc.getElementById("fi-later-fp-actual");

    // Option 3: Collapsed website checksum drawer
    const checksumToggle = doc.getElementById("fi-checksum-toggle");
    const checksumDrawer = doc.getElementById("fi-checksum-drawer");
    const checksumDropzone = doc.getElementById("fi-checksum-dropzone");
    const checksumFileInput = doc.getElementById("fi-checksum-file-input");
    const checksumFileMeta = doc.getElementById("fi-checksum-file-meta");
    const checksumInput = doc.getElementById("fi-checksum-input");
    const checksumBtn = doc.getElementById("fi-checksum-btn");
    const checksumResult = doc.getElementById("fi-checksum-result");
    const checksumBanner = doc.getElementById("fi-checksum-banner");
    const checksumStatus = doc.getElementById("fi-checksum-status");
    const checksumAlg = doc.getElementById("fi-checksum-alg");
    const checksumFpExpected = doc.getElementById("fi-checksum-fp-expected");
    const checksumFpActual = doc.getElementById("fi-checksum-fp-actual");

    let origFile = null;
    let candidateFile = null;
    let protectFile = null;
    let laterTargetFile = null;
    let laterFpFile = null;
    let checksumFile = null;

    /* ----------------------------------------------------------------------
     * Helpers
     * ---------------------------------------------------------------------- */

    function showError(message) {
      errorText.textContent = message;
      errorBanner.hidden = false;
    }

    function clearError() {
      errorBanner.hidden = true;
      errorText.textContent = "";
    }

    function setLoading(active, message) {
      loadingBox.hidden = !active;
      if (message) {
        loadingText.textContent = message;
      }
    }

    function wireDropzone(zoneEl, inputEl, metaEl, onSelected) {
      const updateSelection = (file) => {
        if (!file) return;
        clearError();
        metaEl.textContent = `${file.name} (${formatBytes(file.size)})`;
        onSelected(file);
      };

      zoneEl.addEventListener("click", () => inputEl.click());
      zoneEl.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter" || evt.key === " ") {
          evt.preventDefault();
          inputEl.click();
        }
      });

      zoneEl.addEventListener("dragover", (evt) => {
        evt.preventDefault();
        zoneEl.classList.add("is-dragover");
      });
      zoneEl.addEventListener("dragleave", () => {
        zoneEl.classList.remove("is-dragover");
      });
      zoneEl.addEventListener("drop", (evt) => {
        evt.preventDefault();
        zoneEl.classList.remove("is-dragover");
        if (evt.dataTransfer && evt.dataTransfer.files && evt.dataTransfer.files[0]) {
          updateSelection(evt.dataTransfer.files[0]);
        }
      });

      inputEl.addEventListener("change", () => {
        if (inputEl.files && inputEl.files[0]) {
          updateSelection(inputEl.files[0]);
        }
      });
    }

    function wireDetailsToggle(btnId, panelId) {
      const btn = doc.getElementById(btnId);
      const box = doc.getElementById(panelId);
      if (!btn || !box) return;
      btn.addEventListener("click", () => {
        const expanded = btn.getAttribute("aria-expanded") === "true";
        btn.setAttribute("aria-expanded", String(!expanded));
        box.hidden = expanded;
        btn.textContent = expanded ? "Show technical details" : "Hide technical details";
      });
    }

    function resetDetailsToggle(btnId, panelId) {
      const btn = doc.getElementById(btnId);
      const box = doc.getElementById(panelId);
      if (btn && box) {
        btn.setAttribute("aria-expanded", "false");
        btn.textContent = "Show technical details";
        box.hidden = true;
      }
    }

    async function postForm(url, formData, busyLabel) {
      setLoading(true, busyLabel);
      try {
        const response = await fetch(url, {
          method: "POST",
          body: formData
        });
        let data = null;
        try {
          data = await response.json();
        } catch (_err) {
          throw new Error("Something went wrong reading the server response. Please try again.");
        }
        if (!response.ok) {
          throw new Error((data && data.error) || "We could not check that file. Please try again.");
        }
        return data;
      } finally {
        setLoading(false);
      }
    }

    function renderResultIcon(bannerEl, isOk) {
      const prev = bannerEl.querySelector(".fi-result-icon");
      if (prev) prev.remove();

      const ns = "http://www.w3.org/2000/svg";
      const wrap = doc.createElement("span");
      wrap.className = "fi-result-icon";
      wrap.setAttribute("aria-hidden", "true");

      const svg = doc.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 36 36");
      svg.setAttribute("fill", "none");

      const circle = doc.createElementNS(ns, "circle");
      circle.setAttribute("cx", "18");
      circle.setAttribute("cy", "18");
      circle.setAttribute("r", "15");
      circle.setAttribute("stroke", isOk ? "#00ff88" : "#ff6b7a");
      circle.setAttribute("stroke-width", "2.2");
      circle.setAttribute("class", "fi-draw-circle");
      svg.appendChild(circle);

      const mark = doc.createElementNS(ns, "path");
      mark.setAttribute("d", isOk ? "M11.5 18.5L16 23L25 13.5" : "M12.5 12.5L23.5 23.5M23.5 12.5L12.5 23.5");
      mark.setAttribute("stroke", isOk ? "#00ff88" : "#ff6b7a");
      mark.setAttribute("stroke-width", "2.4");
      mark.setAttribute("stroke-linecap", "round");
      mark.setAttribute("stroke-linejoin", "round");
      mark.setAttribute("class", "fi-draw-mark");
      svg.appendChild(mark);

      wrap.appendChild(svg);
      bannerEl.insertBefore(wrap, bannerEl.firstChild);
    }

    function triggerDownload(filename, text) {
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = doc.createElement("a");
      link.href = url;
      link.download = filename;
      doc.body.appendChild(link);
      link.click();
      doc.body.removeChild(link);
      global.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (global.CyberShieldUI && typeof global.CyberShieldUI.showToast === "function") {
        global.CyberShieldUI.showToast("Fingerprint file saved!");
      }
    }

    errorDismiss.addEventListener("click", clearError);

    wireDetailsToggle("fi-compare-details-btn", "fi-compare-details");
    wireDetailsToggle("fi-later-details-btn", "fi-later-details");
    wireDetailsToggle("fi-checksum-details-btn", "fi-checksum-details");

    /* ----------------------------------------------------------------------
     * Option 1: Compare Two Files
     * ---------------------------------------------------------------------- */

    wireDropzone(origDropzone, origInput, origMeta, (file) => {
      origFile = file;
    });
    wireDropzone(checkDropzone, checkInput, checkMeta, (file) => {
      candidateFile = file;
    });

    compareBtn.addEventListener("click", async () => {
      clearError();
      if (!origFile || !candidateFile) {
        showError("Please choose both files first.");
        return;
      }
      if (origFile.size + candidateFile.size > MAX_UPLOAD_BYTES) {
        showError("Your files are too large. Please keep total uploads under 100 MB.");
        return;
      }

      const formData = new FormData();
      formData.append("original", origFile);
      formData.append("candidate", candidateFile);

      compareBtn.disabled = true;
      try {
        const res = await postForm("/api/compare", formData, "Comparing both files...");
        compareResult.hidden = false;
        compareBanner.classList.toggle("is-match", res.same);
        compareBanner.classList.toggle("is-mismatch", !res.same);
        renderResultIcon(compareBanner, res.same);
        compareStatus.textContent = res.same
          ? "✓ Same. These files are identical"
          : "✗ Different. This file has been changed";
        compareFpOrig.textContent = res.original.fingerprint;
        compareFpCand.textContent = res.candidate.fingerprint;
        resetDetailsToggle("fi-compare-details-btn", "fi-compare-details");
      } catch (err) {
        compareResult.hidden = true;
        showError(err.message);
      } finally {
        compareBtn.disabled = false;
      }
    });

    /* ----------------------------------------------------------------------
     * Option 2: Protect a File, Then Check Later
     * ---------------------------------------------------------------------- */

    wireDropzone(protectDropzone, protectInput, protectMeta, (file) => {
      protectFile = file;
      protectSavedNote.hidden = true;
    });

    saveFpBtn.addEventListener("click", async () => {
      clearError();
      if (!protectFile) {
        showError("Please choose a file first.");
        return;
      }
      if (protectFile.size > MAX_UPLOAD_BYTES) {
        showError("Your file is too large. Please keep uploads under 100 MB.");
        return;
      }

      const formData = new FormData();
      formData.append("file", protectFile);

      saveFpBtn.disabled = true;
      try {
        const res = await postForm("/api/fingerprint", formData, "Creating fingerprint...");
        const payload = {
          version: 1,
          filename: res.filename,
          size: res.size,
          fingerprint: res.fingerprint,
          saved_at: new Date().toISOString()
        };
        const outName = `${res.filename}.fingerprint.json`;
        triggerDownload(outName, JSON.stringify(payload, null, 2));
        protectSavedNote.textContent = `Fingerprint saved as "${outName}". Keep it safe to check your file later.`;
        protectSavedNote.hidden = false;
      } catch (err) {
        showError(err.message);
      } finally {
        saveFpBtn.disabled = false;
      }
    });

    wireDropzone(laterFileDropzone, laterFileInput, laterFileMeta, (file) => {
      laterTargetFile = file;
    });
    wireDropzone(laterFpDropzone, laterFpInput, laterFpMeta, (file) => {
      laterFpFile = file;
    });

    laterCheckBtn.addEventListener("click", async () => {
      clearError();
      if (!laterTargetFile || !laterFpFile) {
        showError("Please choose both your file and the saved fingerprint file.");
        return;
      }
      if (laterTargetFile.size + laterFpFile.size > MAX_UPLOAD_BYTES) {
        showError("Your file is too large. Please keep uploads under 100 MB.");
        return;
      }

      const formData = new FormData();
      formData.append("file", laterTargetFile);
      formData.append("fingerprint_file", laterFpFile);

      laterCheckBtn.disabled = true;
      try {
        const res = await postForm("/api/fingerprint/check", formData, "Checking your file...");
        laterResult.hidden = false;
        laterBanner.classList.toggle("is-match", res.unchanged);
        laterBanner.classList.toggle("is-mismatch", !res.unchanged);
        renderResultIcon(laterBanner, res.unchanged);
        laterStatus.textContent = res.unchanged
          ? "✓ Unchanged. Your file is safe"
          : "✗ Changed. This file was modified since you protected it";
        laterFpExpected.textContent = res.expected_fingerprint;
        laterFpActual.textContent = res.actual_fingerprint;
        resetDetailsToggle("fi-later-details-btn", "fi-later-details");
      } catch (err) {
        laterResult.hidden = true;
        showError(err.message);
      } finally {
        laterCheckBtn.disabled = false;
      }
    });

    /* ----------------------------------------------------------------------
     * Option 3: Collapsed Website Checksum Check
     * ---------------------------------------------------------------------- */

    checksumToggle.addEventListener("click", () => {
      const expanded = checksumToggle.getAttribute("aria-expanded") === "true";
      checksumToggle.setAttribute("aria-expanded", String(!expanded));
      checksumDrawer.hidden = expanded;
    });

    wireDropzone(checksumDropzone, checksumFileInput, checksumFileMeta, (file) => {
      checksumFile = file;
    });

    checksumBtn.addEventListener("click", async () => {
      clearError();
      if (!checksumFile) {
        showError("Please choose a file first.");
        return;
      }
      if (checksumFile.size > MAX_UPLOAD_BYTES) {
        showError("Your file is too large. Please keep uploads under 100 MB.");
        return;
      }
      const code = checksumInput.value.replace(/\s+/g, "");
      if (!code) {
        showError("Please paste the code from the website first.");
        return;
      }

      const formData = new FormData();
      formData.append("file", checksumFile);
      formData.append("checksum", code);

      checksumBtn.disabled = true;
      try {
        const res = await postForm("/api/checksum", formData, "Checking download...");
        checksumResult.hidden = false;
        checksumBanner.classList.toggle("is-match", res.match);
        checksumBanner.classList.toggle("is-mismatch", !res.match);
        renderResultIcon(checksumBanner, res.match);
        checksumStatus.textContent = res.match
          ? "✓ Same. This download matches the website code"
          : "✗ Different. This file does not match the website code";
        checksumAlg.textContent = res.algorithm;
        checksumFpExpected.textContent = res.expected_fingerprint;
        checksumFpActual.textContent = res.actual_fingerprint;
        resetDetailsToggle("fi-checksum-details-btn", "fi-checksum-details");
      } catch (err) {
        checksumResult.hidden = true;
        showError(err.message);
      } finally {
        checksumBtn.disabled = false;
      }
    });
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initFileIntegrity);
    } else {
      initFileIntegrity();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
