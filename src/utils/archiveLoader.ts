import JSZip from 'jszip';
import type { VirtualFile } from '../types';
import { normalizeArchivePath } from './encoding';

export interface ArchiveBuckets {
  messageFiles: VirtualFile[];
  likedPostsFiles: VirtualFile[];
  commentFiles: VirtualFile[];
  storyLikesFiles: VirtualFile[];
  storyPollsFiles: VirtualFile[];
  storySlidersFiles: VirtualFile[];
  followersFiles: VirtualFile[];
  followingFiles: VirtualFile[];
  postsViewedFiles: VirtualFile[];
  videosWatchedFiles: VirtualFile[];
  savedPostsFiles: VirtualFile[];
  personalInfoFiles: VirtualFile[];
  totalJsonCount: number;
}

export interface ArchiveInspectionSummary {
  totalEntries: number;
  jsonCount: number;
  htmlCount: number;
  zipCount: number;
  otherExtensions: string[];
  samplePaths: string[];
}

export interface ArchiveLoadResult {
  files: VirtualFile[];
  summary: ArchiveInspectionSummary;
}

export type LoadProgressCallback = (status: string, percent: number) => void;

function isMacOsMetadataPath(path: string): boolean {
  const norm = normalizeArchivePath(path);
  const parts = norm.split('/');
  const base = parts[parts.length - 1] ?? '';
  return (
    norm.startsWith('__MACOSX/') ||
    norm.includes('/__MACOSX/') ||
    base.startsWith('._')
  );
}

function getExtension(name: string): string {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '(no ext)';
}

function createEmptySummary(): ArchiveInspectionSummary {
  return {
    totalEntries: 0,
    jsonCount: 0,
    htmlCount: 0,
    zipCount: 0,
    otherExtensions: [],
    samplePaths: [],
  };
}

function recordEntryInSummary(
  summary: ArchiveInspectionSummary,
  path: string,
  extSet: Set<string>
): void {
  summary.totalEntries += 1;
  if (summary.samplePaths.length < 5) {
    summary.samplePaths.push(path);
  }
  const lower = path.toLowerCase();
  if (lower.endsWith('.json')) {
    summary.jsonCount += 1;
  } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    summary.htmlCount += 1;
    extSet.add('.html');
  } else if (lower.endsWith('.zip')) {
    summary.zipCount += 1;
    extSet.add('.zip');
  } else {
    extSet.add(getExtension(lower));
  }
}

async function extractZipRecursive(
  blob: Blob,
  prefix: string,
  files: VirtualFile[],
  summary: ArchiveInspectionSummary,
  extSet: Set<string>,
  depth = 0
): Promise<void> {
  const zip = await JSZip.loadAsync(blob);

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const rawNormalized = normalizeArchivePath(entry.name);
    if (isMacOsMetadataPath(rawNormalized)) continue;

    const fullPath = prefix ? `${prefix}/${rawNormalized}` : rawNormalized;
    const lower = rawNormalized.toLowerCase();

    if (lower.endsWith('.zip') && depth < 3) {
      summary.zipCount += 1;
      const nestedBlob = await entry.async('blob');
      await extractZipRecursive(
        nestedBlob,
        fullPath.replace(/\.zip$/i, ''),
        files,
        summary,
        extSet,
        depth + 1
      );
      continue;
    }

    recordEntryInSummary(summary, fullPath, extSet);

    if (lower.endsWith('.json')) {
      files.push({
        path: fullPath,
        readText: () => entry.async('string'),
      });
    }
  }
}

/**
 * Loads JSON VirtualFiles from one or more .zip / .json Files with full archive diagnostics.
 */
export async function loadInputFilesWithDiagnostics(
  inputFiles: File[],
  onProgress?: LoadProgressCallback
): Promise<ArchiveLoadResult> {
  const files: VirtualFile[] = [];
  const summary = createEmptySummary();
  const extSet = new Set<string>();

  for (let i = 0; i < inputFiles.length; i++) {
    const f = inputFiles[i];
    const rawPath = normalizeArchivePath(
      (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
    );
    if (isMacOsMetadataPath(rawPath)) continue;

    const lower = f.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      onProgress?.(
        inputFiles.length > 1
          ? `Extracting ZIP ${i + 1} of ${inputFiles.length}...`
          : 'Reading ZIP archive...',
        10 + Math.round(((i + 1) / inputFiles.length) * 20)
      );
      await extractZipRecursive(f, '', files, summary, extSet, 0);
    } else {
      recordEntryInSummary(summary, rawPath, extSet);
      if (lower.endsWith('.json')) {
        files.push({
          path: rawPath,
          readText: () => f.text(),
        });
      }
    }
  }

  summary.otherExtensions = Array.from(extSet).slice(0, 6);
  onProgress?.(`Indexed ${files.length} JSON files...`, 30);
  return { files, summary };
}

/**
 * Loads JSON VirtualFiles from an Instagram export .zip archive completely in the browser.
 */
export async function loadZipVirtualFiles(
  file: File,
  onProgress?: LoadProgressCallback
): Promise<VirtualFile[]> {
  const result = await loadInputFilesWithDiagnostics([file], onProgress);
  return result.files;
}

/**
 * Loads JSON VirtualFiles from a browser FileList (folder upload or multiple files).
 */
export async function loadFileListVirtualFiles(
  fileList: FileList,
  onProgress?: LoadProgressCallback
): Promise<ArchiveLoadResult> {
  return loadInputFilesWithDiagnostics(Array.from(fileList), onProgress);
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (f: File) => void, error?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: FileSystemEntryLike[]) => void,
      error?: (e: unknown) => void
    ) => void;
  };
}

async function readAllDirectoryEntries(
  reader: NonNullable<FileSystemEntryLike['createReader']> extends () => infer R
    ? R
    : never
): Promise<FileSystemEntryLike[]> {
  const all: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    );
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function traverseEntry(
  entry: FileSystemEntryLike,
  prefix: string,
  files: VirtualFile[],
  summary: ArchiveInspectionSummary,
  extSet: Set<string>
): Promise<void> {
  if (entry.isFile && entry.file) {
    const full = normalizeArchivePath(
      prefix ? `${prefix}/${entry.name}` : entry.name
    );
    if (isMacOsMetadataPath(full)) return;

    const lower = entry.name.toLowerCase();
    // Skip heavy media files without reading into memory
    if (
      /\.(jpg|jpeg|png|webp|gif|mp4|mov|m4a|mp3|wav|ogg|heic)$/i.test(lower)
    ) {
      recordEntryInSummary(summary, full, extSet);
      return;
    }

    const fileObj = await new Promise<File>((resolve, reject) =>
      entry.file!(resolve, reject)
    );

    if (lower.endsWith('.zip')) {
      summary.zipCount += 1;
      await extractZipRecursive(
        fileObj,
        full.replace(/\.zip$/i, ''),
        files,
        summary,
        extSet,
        0
      );
      return;
    }

    recordEntryInSummary(summary, full, extSet);
    if (lower.endsWith('.json')) {
      files.push({
        path: full,
        readText: () => fileObj.text(),
      });
    }
    return;
  }

  if (entry.isDirectory && entry.createReader) {
    if (entry.name === '__MACOSX') return;
    const reader = entry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    for (const child of children) {
      await traverseEntry(child, nextPrefix, files, summary, extSet);
    }
  }
}

/**
 * Handles drag-and-drop items: single/multiple .zip files, unzipped folders, or JSON files.
 */
export async function loadDroppedWithDiagnostics(
  dataTransfer: DataTransfer,
  onProgress?: LoadProgressCallback
): Promise<ArchiveLoadResult> {
  const items = Array.from(dataTransfer.items || []);
  const entries: FileSystemEntryLike[] = [];
  for (const item of items) {
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => unknown;
    };
    const entry = withEntry.webkitGetAsEntry
      ? (withEntry.webkitGetAsEntry() as FileSystemEntryLike | null)
      : null;
    if (entry) entries.push(entry);
  }

  if (entries.length > 0 && entries.some((e) => e.isDirectory)) {
    onProgress?.('Scanning dropped folder...', 15);
    const files: VirtualFile[] = [];
    const summary = createEmptySummary();
    const extSet = new Set<string>();
    for (const entry of entries) {
      await traverseEntry(entry, '', files, summary, extSet);
    }
    summary.otherExtensions = Array.from(extSet).slice(0, 6);
    onProgress?.(`Indexed ${files.length} JSON files...`, 30);
    return { files, summary };
  }

  return loadInputFilesWithDiagnostics(
    Array.from(dataTransfer.files || []),
    onProgress
  );
}

export async function loadDroppedVirtualFiles(
  dataTransfer: DataTransfer,
  onProgress?: LoadProgressCallback
): Promise<VirtualFile[]> {
  const result = await loadDroppedWithDiagnostics(dataTransfer, onProgress);
  return result.files;
}

export function formatNoJsonDiagnostic(summary: ArchiveInspectionSummary): string {
  if (summary.htmlCount > 0) {
    const sample = summary.samplePaths[0]
      ? ` (e.g. "${summary.samplePaths[0]}")`
      : '';
    return `Found ${summary.htmlCount} HTML file${summary.htmlCount === 1 ? '' : 's'} and 0 JSON files${sample}. Instagram defaulted your export to HTML — in Accounts Center → Download your information, switch Format from HTML to JSON and re-download.`;
  }
  if (summary.totalEntries === 0 && summary.zipCount === 0) {
    return 'This upload appears to be empty (0 files found inside). Please select your downloaded Instagram .zip archive or extracted folder.';
  }
  const exts =
    summary.otherExtensions.length > 0
      ? summary.otherExtensions.join(', ')
      : 'unknown types';
  const sample =
    summary.samplePaths.length > 0
      ? ` Sample: ${summary.samplePaths.slice(0, 2).join(', ')}.`
      : '';
  return `No JSON files were found (scanned ${summary.totalEntries} files: ${exts}).${sample} Make sure you exported in JSON format from Instagram.`;
}

/**
 * Classifies VirtualFiles by relative suffix so archives work whether files sit
 * at root or inside your_instagram_activity/, messages/, connections/, etc.
 */
export function bucketArchiveFiles(files: VirtualFile[]): ArchiveBuckets {
  const buckets: ArchiveBuckets = {
    messageFiles: [],
    likedPostsFiles: [],
    commentFiles: [],
    storyLikesFiles: [],
    storyPollsFiles: [],
    storySlidersFiles: [],
    followersFiles: [],
    followingFiles: [],
    postsViewedFiles: [],
    videosWatchedFiles: [],
    savedPostsFiles: [],
    personalInfoFiles: [],
    totalJsonCount: files.length,
  };

  for (const file of files) {
    const p = normalizeArchivePath(file.path).toLowerCase();

    // Messages: inbox/<thread>/message_1.json
    if (/(^|\/)inbox\/[^/]+\/message_\d+\.json$/.test(p)) {
      buckets.messageFiles.push(file);
    } else if (/(^|\/)liked_posts\.json$/.test(p)) {
      buckets.likedPostsFiles.push(file);
    } else if (/(^|\/)post_comments_\d+\.json$/.test(p)) {
      buckets.commentFiles.push(file);
    } else if (/(^|\/)story_likes\.json$/.test(p)) {
      buckets.storyLikesFiles.push(file);
    } else if (/(^|\/)polls\.json$/.test(p)) {
      buckets.storyPollsFiles.push(file);
    } else if (/(^|\/)emoji_sliders\.json$/.test(p)) {
      buckets.storySlidersFiles.push(file);
    } else if (
      /(^|\/)followers_and_following\/followers(_\d+)?\.json$/.test(p) ||
      /(^|\/)followers(_\d+)?\.json$/.test(p)
    ) {
      buckets.followersFiles.push(file);
    } else if (/(^|\/)following\.json$/.test(p)) {
      buckets.followingFiles.push(file);
    } else if (/(^|\/)posts_viewed\.json$/.test(p)) {
      buckets.postsViewedFiles.push(file);
    } else if (/(^|\/)videos_watched\.json$/.test(p)) {
      buckets.videosWatchedFiles.push(file);
    } else if (/(^|\/)saved_posts\.json$/.test(p)) {
      buckets.savedPostsFiles.push(file);
    } else if (/(^|\/)personal_information\.json$/.test(p)) {
      buckets.personalInfoFiles.push(file);
    }
  }

  return buckets;
}

export async function safeParseJson<T = unknown>(
  file: VirtualFile
): Promise<T | null> {
  try {
    const raw = await file.readText();
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
