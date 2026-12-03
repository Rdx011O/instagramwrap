import './styles.css';
import type { ParsedArchive, VirtualFile } from './types';
import {
  buildWrappedReport,
  parseInstagramArchive,
} from './parsers/archiveParser';
import { createDemoArchiveFiles } from './data/demoData';
import { renderUploadView } from './ui/uploadView';
import { renderSlidesView } from './ui/slidesView';

const appRoot = document.querySelector<HTMLElement>('#app')!;
appRoot.innerHTML = `
  <main class="phone-frame" id="phone-frame"></main>
  <aside class="desktop-nav-controls" id="desktop-nav-controls" aria-label="Slide navigation"></aside>
`;

const phoneFrame = appRoot.querySelector<HTMLElement>('#phone-frame')!;
const desktopControls = appRoot.querySelector<HTMLElement>('#desktop-nav-controls');

let currentArchive: ParsedArchive | null = null;
let selectedYear = new Date().getFullYear();
let selectedSelfName: string | undefined;
let cleanupSlides: (() => void) | null = null;

function showStoryView(): void {
  if (!currentArchive) return;
  if (cleanupSlides) {
    cleanupSlides();
    cleanupSlides = null;
  }

  const report = buildWrappedReport(
    currentArchive,
    selectedYear,
    selectedSelfName
  );

  cleanupSlides = renderSlidesView(
    phoneFrame,
    desktopControls,
    currentArchive,
    report,
    {
      onYearChange: (year) => {
        selectedYear = year;
        showStoryView();
      },
      onSelfNameChange: (selfName) => {
        selectedSelfName = selfName;
        showStoryView();
      },
      onResetUpload: () => {
        if (cleanupSlides) {
          cleanupSlides();
          cleanupSlides = null;
        }
        currentArchive = null;
        selectedSelfName = undefined;
        showUploadView();
      },
    }
  );
}

async function processArchiveFiles(
  files: VirtualFile[],
  label: string,
  isDemo = false
): Promise<void> {
  const archive = await parseInstagramArchive(files, label);
  archive.isDemo = isDemo;

  const hasAnyDataset = Object.values(archive.presentDatasets).some(Boolean);
  if (!hasAnyDataset) {
    const sample = files
      .slice(0, 3)
      .map((f) => f.path)
      .join(', ');
    throw new Error(
      `Found ${files.length} JSON file(s) (${sample}), but none matched Instagram activity datasets (messages/inbox, liked_posts, comments, story_interactions, followers/following, or watch history). Make sure your export includes Messages or Activity.`
    );
  }

  currentArchive = archive;
  selectedYear = archive.defaultYear;
  selectedSelfName = archive.detectedSelfName;
  showStoryView();
}

function showUploadView(): void {
  if (desktopControls) desktopControls.innerHTML = '';
  renderUploadView(phoneFrame, {
    onFilesLoaded: async (files, label) => {
      await processArchiveFiles(files, label, false);
    },
    onLoadDemo: async () => {
      const demoYear = new Date().getFullYear();
      const files = createDemoArchiveFiles(demoYear);
      await processArchiveFiles(files, 'Demo Export', true);
    },
  });
}

showUploadView();
