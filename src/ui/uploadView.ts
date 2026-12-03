import type { VirtualFile } from '../types';
import {
  formatNoJsonDiagnostic,
  loadDroppedWithDiagnostics,
  loadFileListVirtualFiles,
  loadInputFilesWithDiagnostics,
  type ArchiveLoadResult,
  type LoadProgressCallback,
} from '../utils/archiveLoader';
import { escapeHtml } from '../utils/encoding';

export interface UploadViewCallbacks {
  onFilesLoaded: (files: VirtualFile[], label: string) => Promise<void>;
  onLoadDemo: () => Promise<void>;
}

export function renderUploadView(
  container: HTMLElement,
  callbacks: UploadViewCallbacks
): void {
  const latestYear = new Date().getFullYear();

  container.innerHTML = `
    <div class="upload-screen">
      <div class="poster-grain" aria-hidden="true"></div>
      <header class="brand-header upload-stagger upload-stagger-1">
        <div class="brand-meta-strip">
          <span class="brand-pill">✦ ${latestYear} Edition</span>
          <span class="brand-edition-code">12-Poster Story</span>
        </div>
        <h1 class="brand-title">Instagram<br/><span class="brand-title-accent">Wrapped</span></h1>
        <p class="brand-subtitle">
          Drop your official Instagram JSON export ZIP or folder to turn your ${latestYear} DMs, likes, stories, and streaks into collectible vertical posters.
        </p>
      </header>

      <div id="drop-zone" class="drop-zone upload-stagger upload-stagger-2" role="button" tabindex="0" aria-label="Drop Instagram export zip or folder">
        <div class="drop-icon-wrap">📦</div>
        <div class="drop-title">Drop your Instagram ZIP or folder</div>
        <p class="drop-hint">
          Supports <code>.zip</code> archives or extracted export folders.<br/>
          Partial exports work too — missing slides skip automatically.
        </p>
        <div class="upload-actions">
          <button type="button" id="btn-pick-zip" class="btn btn-primary">
            Choose .ZIP
          </button>
          <button type="button" id="btn-pick-folder" class="btn btn-secondary">
            Choose Folder
          </button>
        </div>
        <input id="input-zip" type="file" accept=".zip,.json,application/zip,application/json" multiple hidden />
        <input id="input-folder" type="file" webkitdirectory directory multiple hidden />
      </div>

      <button type="button" id="btn-demo-data" class="btn btn-demo upload-stagger upload-stagger-3">
        ✨ Load ${latestYear} Demo Posters
      </button>

      <div id="loading-panel" class="loading-panel" hidden>
        <div class="loading-top">
          <span id="loading-status">Reading archive...</span>
          <span id="loading-percent">0%</span>
        </div>
        <div class="loading-track">
          <div id="loading-fill" class="loading-fill"></div>
        </div>
      </div>

      <div id="error-banner" class="error-banner" hidden></div>

      <div class="privacy-card upload-stagger upload-stagger-4">
        <span class="privacy-badge-icon">🔒</span>
        <div>
          <strong>100% Client-Side &amp; Private.</strong> Your archive is extracted and analyzed strictly in browser memory. Nothing is ever uploaded to any server.
        </div>
      </div>

      <details class="howto-details upload-stagger upload-stagger-5">
        <summary>How to export your Instagram JSON data</summary>
        <ol class="howto-steps">
          <li>Open Instagram → <strong>Settings &amp; activity</strong> → <strong>Accounts Center</strong>.</li>
          <li>Go to <strong>Your information and permissions</strong> → <strong>Download your information</strong>.</li>
          <li>Choose <strong>Download or transfer information</strong>, pick <strong>JSON</strong> format (not HTML), then upload the downloaded <code>.zip</code> here.</li>
        </ol>
      </details>
    </div>
  `;

  const dropZone = container.querySelector<HTMLElement>('#drop-zone')!;
  const btnPickZip = container.querySelector<HTMLButtonElement>('#btn-pick-zip')!;
  const btnPickFolder = container.querySelector<HTMLButtonElement>('#btn-pick-folder')!;
  const btnDemo = container.querySelector<HTMLButtonElement>('#btn-demo-data')!;
  const inputZip = container.querySelector<HTMLInputElement>('#input-zip')!;
  const inputFolder = container.querySelector<HTMLInputElement>('#input-folder')!;
  const loadingPanel = container.querySelector<HTMLElement>('#loading-panel')!;
  const loadingStatus = container.querySelector<HTMLElement>('#loading-status')!;
  const loadingPercent = container.querySelector<HTMLElement>('#loading-percent')!;
  const loadingFill = container.querySelector<HTMLElement>('#loading-fill')!;
  const errorBanner = container.querySelector<HTMLElement>('#error-banner')!;

  const setBusy = (busy: boolean) => {
    btnPickZip.disabled = busy;
    btnPickFolder.disabled = busy;
    btnDemo.disabled = busy;
    loadingPanel.hidden = !busy;
  };

  const setError = (msg: string | null) => {
    if (!msg) {
      errorBanner.hidden = true;
      errorBanner.textContent = '';
    } else {
      errorBanner.hidden = false;
      errorBanner.innerHTML = escapeHtml(msg);
    }
  };

  const onProgress: LoadProgressCallback = (status, percent) => {
    loadingStatus.textContent = status;
    loadingPercent.textContent = `${Math.round(percent)}%`;
    loadingFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  };

  const handleLoadResult = async (result: ArchiveLoadResult, label: string) => {
    if (result.files.length === 0) {
      setBusy(false);
      setError(formatNoJsonDiagnostic(result.summary));
      return;
    }
    try {
      await callbacks.onFilesLoaded(result.files, label);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not parse this Instagram archive.'
      );
    }
  };

  btnPickZip.addEventListener('click', (e) => {
    e.stopPropagation();
    inputZip.click();
  });

  btnPickFolder.addEventListener('click', (e) => {
    e.stopPropagation();
    inputFolder.click();
  });

  dropZone.addEventListener('click', () => {
    inputZip.click();
  });

  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputZip.click();
    }
  });

  inputZip.addEventListener('change', async () => {
    const selected = Array.from(inputZip.files ?? []);
    if (selected.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const result = await loadInputFilesWithDiagnostics(selected, onProgress);
      const label =
        selected.length === 1
          ? selected[0].name
          : `${selected.length} Export Files`;
      await handleLoadResult(result, label);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error
          ? `Failed to read archive: ${err.message}`
          : 'Failed to read archive.'
      );
    }
    inputZip.value = '';
  });

  inputFolder.addEventListener('change', async () => {
    const list = inputFolder.files;
    if (!list || list.length === 0) return;
    setError(null);
    setBusy(true);
    onProgress('Scanning selected folder...', 20);
    try {
      const result = await loadFileListVirtualFiles(list, onProgress);
      await handleLoadResult(result, 'Uploaded Folder');
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error
          ? `Failed to read folder: ${err.message}`
          : 'Failed to read folder.'
      );
    }
    inputFolder.value = '';
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('is-dragover');
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('is-dragover');
  });

  dropZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('is-dragover');
    if (!e.dataTransfer) return;

    setError(null);
    setBusy(true);
    try {
      const result = await loadDroppedWithDiagnostics(e.dataTransfer, onProgress);
      const label = e.dataTransfer.files?.[0]?.name || 'Dropped Export';
      await handleLoadResult(result, label);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error
          ? `Could not read dropped files: ${err.message}`
          : 'Could not read dropped files.'
      );
    }
  });

  btnDemo.addEventListener('click', async () => {
    setError(null);
    setBusy(true);
    onProgress('Generating demo export...', 30);
    try {
      await callbacks.onLoadDemo();
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error ? err.message : 'Failed to load demo data.'
      );
    }
  });
}
