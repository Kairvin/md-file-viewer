import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Navbar from './components/Navbar';
import MarkdownViewer from './components/MarkdownViewer';
import MarkdownEditor from './components/MarkdownEditor';
import TableOfContents from './components/TableOfContents';
import FileSidebar from './components/FileSidebar';
import ConfirmModal from './components/ConfirmModal';
import ToolsModal from './components/ToolsModal';
import WordViewer from './components/WordViewer';
import PptxViewer from './components/PptxViewer';
import { parseMarkdown } from './utils/markdownParser';
import { SAMPLE_MARKDOWN } from './utils/sampleDocument';
import { parseDocxFile, SAMPLE_WORD_HTML } from './utils/docxParser';
import { parsePptxFile, SAMPLE_PRESENTATION_SLIDES } from './utils/pptxParser';
import { showInAppAlert } from './utils/alerts';
import { printToPdf, downloadDirectPdf, downloadMarkdown, downloadHtml } from './utils/pdfExport';
import { getStorageItem, setStorageItem, removeStorageItem, getPlaygroundDraft, clearPlaygroundDraft, safeStorage } from './utils/storage';

// Additional templates
const TECH_TEMPLATE = `# Technical Architecture Document 📐

## Executive Summary
This document defines the high-level architecture and implementation specifications.

> [!NOTE]
> All services adhere to twelve-factor app principles and containerized deployments.

---

## 1. System Architecture Overview

\`\`\`mermaid
flowchart LR
  Client[Web Client] --> Gateway[API Gateway]
  Gateway --> ServiceA[Auth Service]
  Gateway --> ServiceB[Markdown Engine]
  ServiceB --> Cache[(Redis Cache)]
  ServiceB --> S3[(Object Store)]
\`\`\`

### Key Components

1. **Edge Router**: Reverse-proxy and SSL termination.
2. **Worker Pool**: Async rendering cluster for batch jobs.
3. **Storage Tier**: Object storage with redundant CDN distribution.

---

## 2. API Endpoints

| Method | Endpoint | Description | Auth |
| :--- | :--- | :--- | :---: |
| \`POST\` | \`/api/v1/parse\` | Parse markdown stream | Required |
| \`POST\` | \`/api/v1/export/pdf\` | Convert to vector PDF | Required |
| \`GET\`  | \`/api/v1/health\` | Healthcheck status | Public |

---

## 3. Performance SLA

$$ latency_{p99} < 45\\text{ms}, \\quad throughput > 10{,}000\\text{ req/s} $$

> [!IMPORTANT]
> Rate limiting is strictly enforced at 100 requests per second per IP address.
`;

const NOTES_TEMPLATE = `# Meeting Notes 📝

**Date:** ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}  
**Attendees:** Team Leads, Design, Engineering  
**Objective:** Product Roadmap Alignment  

---

## 🎯 Key Decisions

- [x] Adopt modern markdown preview engine across desktop applications.
- [x] Enable 1-click vector PDF generation with automatic styling.
- [x] Provide full-screen Zen reading mode for presentations.

---

## 📋 Discussion Points

### 1. Typography & Readability
The user interface should prioritize readable font sizes, clean margins, and clear visual hierarchy.

> [!TIP]
> Keep headers concise and use bullet lists for scannable summaries.

### 2. Action Items
- [ ] Finalize theme styling presets
- [ ] Review PDF export margins on A4 paper
- [ ] Package standalone portable version for macOS
`;

const DEFAULT_FILES = [
  {
    id: 'sample-showcase',
    name: 'Showcase.md',
    content: SAMPLE_MARKDOWN,
    createdAt: Date.now() - 3600000 * 2,
    updatedAt: Date.now() - 3600000 * 2,
  },
  {
    id: 'sample-tech',
    name: 'Technical-Architecture.md',
    content: TECH_TEMPLATE,
    createdAt: Date.now() - 3600000 * 5,
    updatedAt: Date.now() - 3600000 * 5,
  },
  {
    id: 'sample-notes',
    name: 'Meeting-Notes.md',
    content: NOTES_TEMPLATE,
    createdAt: Date.now() - 3600000 * 24,
    updatedAt: Date.now() - 3600000 * 24,
  }
];

const sanitizeMdFiles = (list) => {
  if (!Array.isArray(list)) return [];
  return list
    .filter(f => f && typeof f === 'object')
    .map((f, idx) => ({
      ...f,
      id: f.id || `file-restored-${idx}-${Date.now()}`,
      name: typeof f.name === 'string' && f.name.trim() ? f.name : `Document-${idx + 1}.md`,
      content: typeof f.content === 'string' ? f.content : '',
      createdAt: f.createdAt || Date.now(),
      updatedAt: f.updatedAt || Date.now(),
    }));
};

export default function App() {
  // Multi-file library state (sync fast-cache from localStorage, full persistence in IndexedDB)
  const [files, setFiles] = useState(() => {
    try {
      const saved = safeStorage.getItem('md_files_library');
      if (saved) {
        const parsed = JSON.parse(saved);
        const sanitized = sanitizeMdFiles(parsed);
        if (sanitized.length > 0) return sanitized;
      }
    } catch (e) {
      console.error('Error reading md_files_library:', e);
    }
    // Backward compatibility: preserve existing custom markdown if any
    try {
      const legacyContent = safeStorage.getItem('md_preview_content');
      if (legacyContent && legacyContent.trim() && legacyContent !== SAMPLE_MARKDOWN) {
        return [
          {
            id: 'file-migrated-1',
            name: 'My-Document.md',
            content: legacyContent,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
          ...DEFAULT_FILES,
        ];
      }
    } catch (e) {
      console.error('Error reading legacy md_preview_content:', e);
    }
    return DEFAULT_FILES;
  });

  const [activeFileId, setActiveFileId] = useState(() => {
    return safeStorage.getItem('md_active_file_id') || 'sample-showcase';
  });

  const [isLibraryHydrated, setIsLibraryHydrated] = useState(false);
  const hasUserMutatedMdRef = useRef(false);
  const hasUserMutatedWordRef = useRef(false);
  const hasUserMutatedPptxRef = useRef(false);
  const hasUserMutatedFoldersRef = useRef(false);

  const [fileResetToken, setFileResetToken] = useState(0);

  const [showFileSidebar, setShowFileSidebar] = useState(() => {
    return typeof window !== 'undefined' && window.innerWidth >= 1024;
  });

  const [viewMode, setViewMode] = useState(() => {
    return (typeof window !== 'undefined' && window.innerWidth < 768) ? 'preview' : 'split';
  });
  const [theme, setTheme] = useState(() => {
    const saved = safeStorage.getItem('md_preview_theme');
    return ['modern', 'github-dark', 'sepia', 'obsidian'].includes(saved) ? saved : 'modern';
  });
  const [columnWidth, setColumnWidth] = useState(() => {
    const saved = safeStorage.getItem('md_preview_width');
    return ['95%', '100%', 'wide', 'standard'].includes(saved) ? saved : '95%';
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [hasPlaygroundEdits, setHasPlaygroundEdits] = useState(false);

  // Active Tool: 'markdown' | 'word' | 'pptx'
  const [activeTool, setActiveTool] = useState(() => {
    const saved = safeStorage.getItem('md_active_tool');
    if (saved === 'word' || saved === 'pptx') return saved;
    return 'markdown';
  });

  const [showToolsModal, setShowToolsModal] = useState(false);

  // Word Document library state
  const [wordFiles, setWordFiles] = useState(() => {
    try {
      const saved = safeStorage.getItem('docx_files_library');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sanitized = parsed.filter(f => f && typeof f === 'object' && typeof f.name === 'string');
          if (sanitized.length > 0) return sanitized;
        }
      }
    } catch {}
    return [
      {
        id: 'sample-word-brief',
        name: 'Sample-Executive-Brief.docx',
        format: 'docx',
        updatedAt: Date.now() - 3600000 * 2,
      }
    ];
  });
  const [activeWordId, setActiveWordId] = useState(() => {
    return safeStorage.getItem('docx_active_id') || 'sample-word-brief';
  });

  const [wordData, setWordData] = useState(() => {
    try {
      const saved = safeStorage.getItem('docx_active_doc');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && typeof parsed.html === 'string') {
          return {
            fileName: typeof parsed.fileName === 'string' ? parsed.fileName : 'Document.docx',
            html: parsed.html
          };
        }
      }
    } catch {}
    return {
      fileName: 'Sample-Executive-Brief.docx',
      html: SAMPLE_WORD_HTML
    };
  });

  // PowerPoint Presentation library state
  const [pptxFiles, setPptxFiles] = useState(() => {
    try {
      const saved = safeStorage.getItem('pptx_files_library');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sanitized = parsed.filter(f => f && typeof f === 'object' && typeof f.name === 'string');
          if (sanitized.length > 0) return sanitized;
        }
      }
    } catch {}
    return [
      {
        id: 'sample-pptx-arch',
        name: 'Sample-Architecture-Review.pptx',
        format: 'pptx',
        slideCount: 5,
        updatedAt: Date.now() - 3600000 * 3,
      }
    ];
  });
  const [activePptxId, setActivePptxId] = useState(() => {
    return safeStorage.getItem('pptx_active_id') || 'sample-pptx-arch';
  });

  const [pptxData, setPptxData] = useState(() => {
    try {
      const saved = safeStorage.getItem('pptx_active_deck');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.slides)) {
          return {
            fileName: typeof parsed.fileName === 'string' ? parsed.fileName : 'Presentation.pptx',
            slides: parsed.slides
          };
        }
      }
    } catch {}
    return {
      fileName: 'Sample-Architecture-Review.pptx',
      slides: SAMPLE_PRESENTATION_SLIDES
    };
  });

  // Sync active tool and active IDs to localStorage
  useEffect(() => {
    safeStorage.setItem('md_active_tool', activeTool);
  }, [activeTool]);

  useEffect(() => {
    safeStorage.setItem('docx_active_id', activeWordId);
  }, [activeWordId]);

  useEffect(() => {
    safeStorage.setItem('pptx_active_id', activePptxId);
  }, [activePptxId]);

  // In-App Confirmation & Alert Modal state
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    fileName: '',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    variant: 'danger',
    isAlert: false,
    onConfirm: () => {},
  });

  const closeConfirmModal = useCallback(() => {
    setConfirmModal(prev => ({ ...prev, isOpen: false }));
  }, []);

  // Listen for software in-app alert dispatches
  useEffect(() => {
    const handleAppAlert = (e) => {
      const { message, title = 'Notice', variant = 'warning', confirmLabel = 'Got it' } = e.detail || {};
      setConfirmModal({
        isOpen: true,
        title,
        message,
        fileName: '',
        confirmLabel,
        cancelLabel: '',
        isAlert: true,
        variant,
        onConfirm: closeConfirmModal,
      });
    };

    window.addEventListener('app-alert', handleAppAlert);
    return () => window.removeEventListener('app-alert', handleAppAlert);
  }, [closeConfirmModal]);

  // Sidebar folders library state
  const [folders, setFolders] = useState(() => {
    try {
      const saved = safeStorage.getItem('document_folders_library');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(f => f && typeof f === 'object' && f.id);
      }
    } catch {}
    return [];
  });

  // Hydrate all document libraries & active documents from high-capacity IndexedDB on startup
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Purge heavy legacy caches from 5MB localStorage so quota stays free
        safeStorage.removeItem('docx_active_doc');
        safeStorage.removeItem('pptx_active_deck');
        safeStorage.removeItem('md_preview_content');

        const [idbMdFiles, idbActiveMdId, idbWordFiles, idbPptxFiles, idbFolders] = await Promise.all([
          getStorageItem('settings', 'md_files_library'),
          getStorageItem('settings', 'md_active_file_id'),
          getStorageItem('settings', 'docx_files_library'),
          getStorageItem('settings', 'pptx_files_library'),
          getStorageItem('settings', 'document_folders_library'),
        ]);

        if (!active) return;

        // 1. Hydrate Markdown library
        if (!hasUserMutatedMdRef.current) {
          if (Array.isArray(idbMdFiles) && idbMdFiles.length > 0) {
            const sanitized = sanitizeMdFiles(idbMdFiles);
            if (sanitized.length > 0) {
              setFiles(sanitized);
              const preferredId = typeof idbActiveMdId === 'string' ? idbActiveMdId : safeStorage.getItem('md_active_file_id');
              if (preferredId && sanitized.some(f => f.id === preferredId)) {
                setActiveFileId(preferredId);
              }
            }
          } else {
            await setStorageItem('settings', 'md_files_library', files);
            await setStorageItem('settings', 'md_active_file_id', activeFileId);
          }
        }

        // 2. Hydrate Word library & active Word document content from IndexedDB
        if (!hasUserMutatedWordRef.current) {
          if (Array.isArray(idbWordFiles) && idbWordFiles.length > 0) {
            const sanitizedWord = idbWordFiles.filter(f => f && typeof f === 'object' && typeof f.name === 'string');
            if (sanitizedWord.length > 0) setWordFiles(sanitizedWord);
          } else {
            await setStorageItem('settings', 'docx_files_library', wordFiles);
          }

          if (activeWordId && activeWordId !== 'sample-word-brief') {
            const storedWord = await getStorageItem('documents', activeWordId);
            if (active && storedWord && typeof storedWord.html === 'string') {
              setWordData({
                fileName: storedWord.name || 'Document.docx',
                html: storedWord.html
              });
            }
          }
        }

        // 3. Hydrate PPTX library & active PPTX deck content from IndexedDB
        if (!hasUserMutatedPptxRef.current) {
          if (Array.isArray(idbPptxFiles) && idbPptxFiles.length > 0) {
            const sanitizedPptx = idbPptxFiles.filter(f => f && typeof f === 'object' && typeof f.name === 'string');
            if (sanitizedPptx.length > 0) setPptxFiles(sanitizedPptx);
          } else {
            await setStorageItem('settings', 'pptx_files_library', pptxFiles);
          }

          if (activePptxId && activePptxId !== 'sample-pptx-arch') {
            const storedPptx = await getStorageItem('documents', activePptxId);
            if (active && storedPptx && Array.isArray(storedPptx.slides)) {
              setPptxData({
                fileName: storedPptx.name || 'Presentation.pptx',
                slides: storedPptx.slides
              });
            }
          }
        }

        // 4. Hydrate Folders
        if (!hasUserMutatedFoldersRef.current) {
          if (Array.isArray(idbFolders)) {
            setFolders(idbFolders.filter(f => f && typeof f === 'object' && f.id));
          } else if (folders.length > 0) {
            await setStorageItem('settings', 'document_folders_library', folders);
          }
        }
      } catch (err) {
        console.warn('Failed to hydrate libraries from IndexedDB:', err);
      } finally {
        if (active) setIsLibraryHydrated(true);
      }
    })();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isLibraryHydrated) return;
    setStorageItem('settings', 'document_folders_library', folders);
    try {
      const ok = safeStorage.setItem('document_folders_library', JSON.stringify(folders));
      if (!ok) safeStorage.removeItem('document_folders_library');
    } catch {}
  }, [folders, isLibraryHydrated]);

  useEffect(() => {
    if (!isLibraryHydrated) return;
    setStorageItem('settings', 'docx_files_library', wordFiles);
    try {
      const ok = safeStorage.setItem('docx_files_library', JSON.stringify(wordFiles));
      if (!ok) safeStorage.removeItem('docx_files_library');
    } catch {}
  }, [wordFiles, isLibraryHydrated]);

  useEffect(() => {
    if (!isLibraryHydrated) return;
    setStorageItem('settings', 'pptx_files_library', pptxFiles);
    try {
      const ok = safeStorage.setItem('pptx_files_library', JSON.stringify(pptxFiles));
      if (!ok) safeStorage.removeItem('pptx_files_library');
    } catch {}
  }, [pptxFiles, isLibraryHydrated]);

  // Folder management handlers
  const handleCreateFolder = useCallback((category, name) => {
    hasUserMutatedFoldersRef.current = true;
    const folderId = `folder-${category}-${Date.now()}`;
    const newFolder = {
      id: folderId,
      name: (name && name.trim()) || 'New Folder',
      category,
      createdAt: Date.now()
    };
    setFolders(prev => [...prev, newFolder]);
    return folderId;
  }, []);

  const handleRenameFolder = useCallback((folderId, newName) => {
    hasUserMutatedFoldersRef.current = true;
    setFolders(prev => prev.map(f => f.id === folderId ? { ...f, name: newName } : f));
  }, []);

  const handleDeleteFolder = useCallback((folderId) => {
    const folder = folders.find(f => f.id === folderId);
    if (!folder) return;
    setConfirmModal({
      isOpen: true,
      title: 'Delete Folder',
      fileName: folder.name,
      message: `Are you sure you want to delete "${folder.name}"? All files inside it will be kept and moved to the main list.`,
      confirmLabel: 'Delete Folder',
      cancelLabel: 'Cancel',
      variant: 'danger',
      isAlert: false,
      onConfirm: () => {
        hasUserMutatedFoldersRef.current = true;
        setFolders(prev => prev.filter(f => f.id !== folderId));
        if (folder.category === 'markdown') {
          hasUserMutatedMdRef.current = true;
          setFiles(prev => prev.map(file => file.folderId === folderId ? { ...file, folderId: null } : file));
        } else if (folder.category === 'word') {
          hasUserMutatedWordRef.current = true;
          setWordFiles(prev => prev.map(file => file.folderId === folderId ? { ...file, folderId: null } : file));
        } else if (folder.category === 'pptx') {
          hasUserMutatedPptxRef.current = true;
          setPptxFiles(prev => prev.map(file => file.folderId === folderId ? { ...file, folderId: null } : file));
        }
        closeConfirmModal();
      }
    });
  }, [folders, closeConfirmModal]);

  const handleMoveFileToFolder = useCallback((fileIdOrIds, targetFolderId, category) => {
    const ids = Array.isArray(fileIdOrIds) ? fileIdOrIds : [fileIdOrIds];
    const idSet = new Set(ids);
    if (category === 'markdown') {
      hasUserMutatedMdRef.current = true;
      setFiles(prev => prev.map(f => idSet.has(f.id) ? { ...f, folderId: targetFolderId } : f));
    } else if (category === 'word') {
      hasUserMutatedWordRef.current = true;
      setWordFiles(prev => prev.map(f => idSet.has(f.id) ? { ...f, folderId: targetFolderId } : f));
    } else if (category === 'pptx') {
      hasUserMutatedPptxRef.current = true;
      setPptxFiles(prev => prev.map(f => idSet.has(f.id) ? { ...f, folderId: targetFolderId } : f));
    }
  }, []);



  // Active file derived from state
  const activeFile = useMemo(() => {
    return files.find(f => f && f.id === activeFileId) || files[0] || {
      id: 'default',
      name: 'Untitled.md',
      content: '',
    };
  }, [files, activeFileId]);

  const content = typeof activeFile?.content === 'string' ? activeFile.content : '';
  const fileName = typeof activeFile?.name === 'string' && activeFile.name ? activeFile.name : 'Untitled.md';

  // Make sure activeFileId tracks a valid file (wait until IndexedDB hydration completes)
  useEffect(() => {
    if (!isLibraryHydrated) return;
    if (activeFile && activeFile.id !== activeFileId) {
      setActiveFileId(activeFile.id);
    }
  }, [activeFile, activeFileId, isLibraryHydrated]);

  // Persist Markdown library to high-capacity IndexedDB (primary) + localStorage (small-library fast cache)
  useEffect(() => {
    if (!isLibraryHydrated) return;
    setStorageItem('settings', 'md_files_library', files);
    try {
      const serialized = JSON.stringify(files);
      const fitInLocal = safeStorage.setItem('md_files_library', serialized);
      if (!fitInLocal) {
        safeStorage.removeItem('md_files_library');
      }
      safeStorage.removeItem('md_preview_content');
    } catch (e) {
      console.error('Failed to sync md_files_library:', e);
    }
  }, [files, isLibraryHydrated]);

  // Sync active file ID to localStorage and IndexedDB
  useEffect(() => {
    if (!isLibraryHydrated) return;
    safeStorage.setItem('md_active_file_id', activeFileId);
    setStorageItem('settings', 'md_active_file_id', activeFileId);
  }, [activeFileId, isLibraryHydrated]);

  // Sync columnWidth to localStorage
  useEffect(() => {
    safeStorage.setItem('md_preview_width', columnWidth);
  }, [columnWidth]);

  // Sync theme to localStorage and HTML root
  useEffect(() => {
    safeStorage.setItem('md_preview_theme', theme);
    const root = document.documentElement;
    if (theme === 'github-dark' || theme === 'obsidian') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Automatically adapt view mode on mobile screens
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768 && viewMode === 'split') {
        setViewMode('preview');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [viewMode]);

  // Parse markdown into HTML, TOC, and Stats
  const { html, toc, stats } = useMemo(() => {
    return parseMarkdown(content);
  }, [content]);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!isFullscreen) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      setIsFullscreen(true);
    } else {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    }
  }, [isFullscreen]);

  // Keyboard shortcuts
  useEffect(() => {
    const isEditableElement = (el) => {
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName ? el.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.getAttribute && el.getAttribute('contenteditable') === 'true') return true;
      if (typeof el.closest === 'function') {
        if (el.closest('[contenteditable="true"]')) return true;
        if (el.closest('#preview-paper, #word-paper, .pptx-slide-editable-body, .playground-paper')) return true;
      }
      return false;
    };

    const isUserEditing = (e) => {
      if (isEditableElement(e?.target)) return true;
      if (typeof document !== 'undefined' && isEditableElement(document.activeElement)) return true;
      return false;
    };

    const handleKeyDown = (e) => {
      const isEditing = isUserEditing(e) || viewMode === 'playground';

      // Fullscreen toggle via F11 or Cmd/Ctrl+Shift+F works globally
      if (e.key === 'F11' || ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'F' || e.key === 'f'))) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      // Plain 'f' or 'F' toggles fullscreen ONLY in pure read-only preview mode when NOT editing
      if (
        (e.key === 'f' || e.key === 'F') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        activeTool === 'markdown' &&
        viewMode === 'preview' &&
        !isEditing
      ) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      // Toggle sidebar with Cmd/Ctrl + B (only when not editing text, so Cmd+B stays available for Bold)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'b' || e.key === 'B')) {
        if (isEditing) {
          // Allow bold text formatting in playground / contentEditable / editor
          return;
        }
        e.preventDefault();
        setShowFileSidebar(prev => !prev);
        return;
      }

      // Exit fullscreen with Escape
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        return;
      }

      // Save / Export
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 's' || e.key === 'S')) {
        if (viewMode === 'playground' || activeTool !== 'markdown') return;
        e.preventDefault();
        downloadMarkdown(content, fileName);
        return;
      }

      // Print to PDF (Markdown only)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'p' || e.key === 'P')) {
        if (activeTool === 'markdown') {
          e.preventDefault();
          printToPdf(fileName.replace(/\.md$/, ''));
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, toggleFullscreen, content, fileName, viewMode, activeTool]);

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [isFullscreen]);

  // File mutations
  const handleContentChange = useCallback((newText) => {
    hasUserMutatedMdRef.current = true;
    setFiles(prev => prev.map(f => f.id === activeFile.id ? { ...f, content: newText, updatedAt: Date.now() } : f));
  }, [activeFile.id]);

  const handleFileNameChange = useCallback((newName) => {
    hasUserMutatedMdRef.current = true;
    setFiles(prev => prev.map(f => f.id === activeFile.id ? { ...f, name: newName, updatedAt: Date.now() } : f));
  }, [activeFile.id]);

  const handleSelectFile = (fileId) => {
    setActiveTool('markdown');
    if (fileId === activeFile.id) {
      setFileResetToken(t => t + 1);
      return;
    }
    if (hasPlaygroundEdits) {
      setConfirmModal({
        isOpen: true,
        title: 'Unsaved Changes in Playground',
        fileName: activeFile.name,
        message: 'You have unsaved changes in Playground. If you switch documents now, your unsaved edits will be lost.',
        confirmLabel: 'Discard & Switch',
        cancelLabel: 'Keep Editing',
        variant: 'warning',
        onConfirm: () => {
          setHasPlaygroundEdits(false);
          setActiveFileId(fileId);
          setFileResetToken(t => t + 1);
          closeConfirmModal();
        }
      });
      return;
    }
    setActiveFileId(fileId);
    setFileResetToken(t => t + 1);
  };

  const handleNewFile = () => {
    const createDoc = () => {
      const id = `file-${Date.now()}`;
      const count = files.filter(f => f.name.toLowerCase().startsWith('untitled')).length;
      const newName = count === 0 ? 'Untitled.md' : `Untitled-${count + 1}.md`;
      const initialContent = `# ${newName.replace(/\.md$/, '')}\n\nStart typing your markdown here...`;

      const newDoc = {
        id,
        name: newName,
        content: initialContent,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      hasUserMutatedMdRef.current = true;
      setFiles(prev => {
        const next = [newDoc, ...prev];
        setStorageItem('settings', 'md_files_library', next);
        return next;
      });
      setActiveFileId(id);
      setStorageItem('settings', 'md_active_file_id', id);
      setFileResetToken(t => t + 1);
      setHasPlaygroundEdits(false);
      if (viewMode === 'preview') {
        setViewMode('split');
      }
    };

    if (hasPlaygroundEdits) {
      setConfirmModal({
        isOpen: true,
        title: 'Unsaved Changes in Playground',
        fileName: activeFile.name,
        message: 'You have unsaved changes in Playground. If you create a new document now, your unsaved edits will be lost.',
        confirmLabel: 'Discard & Create',
        cancelLabel: 'Keep Editing',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          createDoc();
        }
      });
      return;
    }
    createDoc();
  };

  const handleRenameFile = (fileId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    hasUserMutatedMdRef.current = true;
    const formatted = trimmed.endsWith('.md') ? trimmed : `${trimmed}.md`;
    setFiles(prev => prev.map(f => f.id === fileId ? { ...f, name: formatted, updatedAt: Date.now() } : f));
  };

  const handleDeleteFile = (fileId) => {
    const fileToDelete = files.find(f => f.id === fileId);
    if (!fileToDelete) return;

    setConfirmModal({
      isOpen: true,
      title: 'Delete Document',
      fileName: fileToDelete.name,
      message: 'Are you sure you want to delete this document? This action cannot be undone and will permanently remove all drafts, notes, and annotations for this file.',
      confirmLabel: 'Delete File',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: () => {
        hasUserMutatedMdRef.current = true;
        try {
          safeStorage.removeItem(`md_playground_saved_${fileToDelete.name}`);
          clearPlaygroundDraft(`md_draft_${fileToDelete.name}`);
        } catch (e) {}

        const remaining = files.filter(f => f.id !== fileId);
        if (remaining.length > 0) {
          setFiles(remaining);
          setStorageItem('settings', 'md_files_library', remaining);
        }

        if (activeFileId === fileId) {
          if (remaining.length > 0) {
            setActiveFileId(remaining[0].id);
            setStorageItem('settings', 'md_active_file_id', remaining[0].id);
            setFileResetToken(t => t + 1);
          } else {
            const fallbackId = `file-${Date.now()}`;
            const fallbackDoc = {
              id: fallbackId,
              name: 'Untitled.md',
              content: '# Untitled\n\nStart typing your markdown here...',
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setFiles([fallbackDoc]);
            setStorageItem('settings', 'md_files_library', [fallbackDoc]);
            setActiveFileId(fallbackId);
            setStorageItem('settings', 'md_active_file_id', fallbackId);
            setFileResetToken(t => t + 1);
          }
        } else if (remaining.length === 0) {
          const fallbackId = `file-${Date.now()}`;
          const fallbackDoc = {
            id: fallbackId,
            name: 'Untitled.md',
            content: '# Untitled\n\nStart typing your markdown here...',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          setFiles([fallbackDoc]);
          setStorageItem('settings', 'md_files_library', [fallbackDoc]);
          setActiveFileId(fallbackId);
          setStorageItem('settings', 'md_active_file_id', fallbackId);
        }
        closeConfirmModal();
      }
    });
  };

  const handleOpenFile = (name, text) => {
    const lowerName = name.toLowerCase();
    const formattedName = lowerName.endsWith('.md') || lowerName.endsWith('.txt') || lowerName.endsWith('.markdown') ? name : `${name}.md`;
    const existing = files.find(f => f.name.toLowerCase() === formattedName.toLowerCase());

    const openDoc = (replaceExisting = false) => {
      hasUserMutatedMdRef.current = true;
      if (existing && replaceExisting) {
        try {
          safeStorage.removeItem(`md_playground_saved_${existing.name}`);
          clearPlaygroundDraft(`md_draft_${existing.name}`);
        } catch (e) {}

        setFiles(prev => {
          const next = prev.map(f => f.id === existing.id ? { ...f, content: text, updatedAt: Date.now() } : f);
          setStorageItem('settings', 'md_files_library', next);
          return next;
        });
        setActiveFileId(existing.id);
        setStorageItem('settings', 'md_active_file_id', existing.id);
        setActiveTool('markdown');
        setHasPlaygroundEdits(false);
        setFileResetToken(t => t + 1);
        showInAppAlert(`Replaced "${formattedName}" with imported version.`, 'File Replaced', 'info');
      } else if (!existing) {
        const id = `file-${Date.now()}`;
        const newDoc = {
          id,
          name: formattedName,
          content: text,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setFiles(prev => {
          const next = [newDoc, ...prev];
          setStorageItem('settings', 'md_files_library', next);
          return next;
        });
        setActiveFileId(id);
        setStorageItem('settings', 'md_active_file_id', id);
        setActiveTool('markdown');
        setHasPlaygroundEdits(false);
        setFileResetToken(t => t + 1);
      }
    };

    if (existing) {
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: formattedName,
        message: `A file named "${formattedName}" already exists. Do you want to replace it?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          if (hasPlaygroundEdits) {
            setConfirmModal({
              isOpen: true,
              title: 'Unsaved Changes in Playground',
              fileName: activeFile.name,
              message: 'You have unsaved changes in Playground. Replacing this file will discard your unsaved edits.',
              confirmLabel: 'Discard & Replace',
              cancelLabel: 'Keep Editing',
              variant: 'warning',
              onConfirm: () => {
                closeConfirmModal();
                openDoc(true);
              }
            });
            return;
          }
          openDoc(true);
        },
        onCancel: () => {
          closeConfirmModal();
        }
      });
      return;
    }

    if (hasPlaygroundEdits) {
      setConfirmModal({
        isOpen: true,
        title: 'Unsaved Changes in Playground',
        fileName: activeFile.name,
        message: 'You have unsaved changes in Playground. Opening another file without saving will discard your edits.',
        confirmLabel: 'Discard & Open',
        cancelLabel: 'Keep Editing',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          openDoc(false);
        }
      });
      return;
    }
    openDoc(false);
  };

  const handleLoadSample = (type) => {
    const loadSample = () => {
      setHasPlaygroundEdits(false);
      let targetId = '';
      let targetName = '';
      let targetContent = '';

      if (type === 'showcase') {
        targetId = 'sample-showcase';
        targetName = 'Showcase.md';
        targetContent = SAMPLE_MARKDOWN;
      } else if (type === 'tech') {
        targetId = 'sample-tech';
        targetName = 'Technical-Architecture.md';
        targetContent = TECH_TEMPLATE;
      } else if (type === 'notes') {
        targetId = 'sample-notes';
        targetName = 'Meeting-Notes.md';
        targetContent = NOTES_TEMPLATE;
      }

      hasUserMutatedMdRef.current = true;
      const existing = files.find(f => f.id === targetId || f.name.toLowerCase() === targetName.toLowerCase());
      if (existing) {
        setActiveFileId(existing.id);
      } else {
        const newDoc = {
          id: targetId || `sample-${Date.now()}`,
          name: targetName,
          content: targetContent,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setFiles(prev => [newDoc, ...prev]);
        setActiveFileId(newDoc.id);
      }
      setFileResetToken(t => t + 1);
    };

    if (hasPlaygroundEdits) {
      setConfirmModal({
        isOpen: true,
        title: 'Unsaved Changes in Playground',
        fileName: activeFile.name,
        message: 'You have unsaved changes in Playground. Loading a starter template will discard your unsaved edits.',
        confirmLabel: 'Discard & Load',
        cancelLabel: 'Keep Editing',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          loadSample();
        }
      });
      return;
    }
    loadSample();
  };

  // Select Word Document from library
  const handleSelectWordFile = useCallback(async (docId) => {
    setActiveTool('word');
    setActiveWordId(docId);

    if (docId === 'sample-word-brief') {
      const sample = {
        fileName: 'Sample-Executive-Brief.docx',
        html: SAMPLE_WORD_HTML
      };
      setWordData(sample);
      return;
    }

    try {
      const stored = await getStorageItem('documents', docId);
      if (stored && stored.html) {
        const doc = {
          fileName: stored.name || 'Document.docx',
          html: stored.html
        };
        setWordData(doc);
      }
    } catch (e) {
      console.error('Failed to load Word document from IndexedDB:', e);
    }
  }, []);

  // Delete Word Document from library
  const handleDeleteWordFile = useCallback((docId) => {
    const docToDelete = wordFiles.find(f => f.id === docId);
    setConfirmModal({
      isOpen: true,
      title: 'Delete Word Document',
      fileName: docToDelete?.name || 'Document.docx',
      message: 'Are you sure you want to delete this Word document? This action cannot be undone and will permanently remove all drafts and annotations.',
      confirmLabel: 'Delete File',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        hasUserMutatedWordRef.current = true;
        let remaining = [];
        setWordFiles(prev => {
          remaining = prev.filter(f => f.id !== docId);
          setStorageItem('settings', 'docx_files_library', remaining);
          return remaining;
        });
        await removeStorageItem('documents', docId);
        if (docToDelete) {
          await clearPlaygroundDraft('word_draft_' + docToDelete.name);
        }

        if (activeWordId === docId) {
          if (remaining.length > 0) {
            handleSelectWordFile(remaining[0].id);
          } else {
            setActiveWordId(null);
            setWordData({ fileName: '', html: '' });
          }
        }
        closeConfirmModal();
      }
    });
  }, [wordFiles, activeWordId, handleSelectWordFile, closeConfirmModal]);

  // Rename Word Document
  const handleRenameWordFile = useCallback(async (docId, newName) => {
    hasUserMutatedWordRef.current = true;
    setWordFiles(prev => {
      const next = prev.map(f => f.id === docId ? { ...f, name: newName, updatedAt: Date.now() } : f);
      setStorageItem('settings', 'docx_files_library', next);
      return next;
    });
    const stored = await getStorageItem('documents', docId);
    if (stored) {
      await setStorageItem('documents', docId, { ...stored, name: newName });
    }
    if (activeWordId === docId) {
      setWordData(prev => ({ ...prev, fileName: newName }));
    }
  }, [activeWordId]);

  // Open & Parse Word (.docx) file
  const handleOpenDocxFile = useCallback(async (file) => {
    if (!file) return;

    const existing = wordFiles.find(f => f.name.toLowerCase() === file.name.toLowerCase());

    const proceedParse = async (replace = false) => {
      try {
        await clearPlaygroundDraft('word_draft_' + file.name);
        const result = await parseDocxFile(file);
        if (result.success) {
          hasUserMutatedWordRef.current = true;
          const docId = (existing && replace) ? existing.id : 'docx-' + Date.now();
          const folderId = (existing && replace) ? existing.folderId : null;
          const newDoc = { id: docId, name: file.name, html: result.html, format: 'docx', folderId };
          
          await setStorageItem('documents', docId, newDoc);

          const newMeta = {
            id: docId,
            name: file.name,
            format: 'docx',
            folderId,
            updatedAt: Date.now(),
          };

          setWordFiles(prev => {
            const next = (existing && replace)
              ? prev.map(f => f.id === docId ? newMeta : f)
              : [newMeta, ...prev.filter(f => f.name.toLowerCase() !== file.name.toLowerCase())];
            setStorageItem('settings', 'docx_files_library', next);
            return next;
          });

          setActiveWordId(docId);
          setWordData({ fileName: file.name, html: result.html });
          setActiveTool('word');
          showInAppAlert(
            (existing && replace)
              ? `Replaced Word document "${file.name}".`
              : `Loaded Word document "${file.name}" with ${result.words || 0} words.`,
            'Word File Ready',
            'info'
          );
        } else {
          showInAppAlert(result.error || 'Failed to parse Word document.', 'Word File Error', 'danger');
        }
      } catch (err) {
        showInAppAlert(err.message || 'Error reading Word file.', 'Word File Error', 'danger');
      }
    };

    if (existing) {
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: file.name,
        message: `A Word document named "${file.name}" already exists. Do you want to replace it?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          proceedParse(true);
        },
        onCancel: () => {
          closeConfirmModal();
        }
      });
      return;
    }

    proceedParse(false);
  }, [wordFiles, closeConfirmModal]);

  // Select PowerPoint Deck from library
  const handleSelectPptxFile = useCallback(async (deckId) => {
    setActiveTool('pptx');
    setActivePptxId(deckId);

    if (deckId === 'sample-pptx-arch') {
      const sample = {
        fileName: 'Sample-Architecture-Review.pptx',
        slides: SAMPLE_PRESENTATION_SLIDES
      };
      setPptxData(sample);
      return;
    }

    try {
      const stored = await getStorageItem('documents', deckId);
      if (stored && stored.slides) {
        const deck = {
          fileName: stored.name || 'Presentation.pptx',
          slides: stored.slides
        };
        setPptxData(deck);
      }
    } catch (e) {
      console.error('Failed to load PowerPoint deck from IndexedDB:', e);
    }
  }, []);

  // Load Sample Word Doc
  const handleLoadSampleWord = useCallback(() => {
    setActiveTool('word');
    setActiveWordId('sample-word-brief');
    const sample = {
      fileName: 'Sample-Project-Brief.docx',
      html: SAMPLE_WORD_HTML
    };
    setWordData(sample);
  }, []);

  // Delete PowerPoint Deck from library
  const handleDeletePptxFile = useCallback((deckId) => {
    const deckToDelete = pptxFiles.find(f => f.id === deckId);
    setConfirmModal({
      isOpen: true,
      title: 'Delete PowerPoint Presentation',
      fileName: deckToDelete?.name || 'Presentation.pptx',
      message: 'Are you sure you want to delete this PowerPoint deck? This action cannot be undone and will remove all cached slides.',
      confirmLabel: 'Delete Presentation',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        hasUserMutatedPptxRef.current = true;
        let remaining = [];
        setPptxFiles(prev => {
          remaining = prev.filter(f => f.id !== deckId);
          setStorageItem('settings', 'pptx_files_library', remaining);
          return remaining;
        });
        await removeStorageItem('documents', deckId);
        if (deckToDelete) {
          await clearPlaygroundDraft('pptx_draft_' + deckToDelete.name);
        }

        if (activePptxId === deckId) {
          if (remaining.length > 0) {
            handleSelectPptxFile(remaining[0].id);
          } else {
            setActivePptxId(null);
            setPptxData({ fileName: '', slides: [] });
          }
        }
        closeConfirmModal();
      }
    });
  }, [pptxFiles, activePptxId, handleSelectPptxFile, closeConfirmModal]);

  // Batch delete files across Markdown, Word, and PowerPoint
  const handleBatchDeleteFiles = useCallback(({ markdownIds = [], wordIds = [], pptxIds = [] }) => {
    const totalCount = markdownIds.length + wordIds.length + pptxIds.length;
    if (totalCount === 0) return;

    setConfirmModal({
      isOpen: true,
      title: `Delete ${totalCount} ${totalCount === 1 ? 'Document' : 'Documents'}`,
      fileName: `${totalCount} selected ${totalCount === 1 ? 'file' : 'files'}`,
      message: `Are you sure you want to delete ${totalCount === 1 ? 'this document' : `these ${totalCount} documents`}? This action cannot be undone and will permanently remove all drafts, notes, and annotations for these files.`,
      confirmLabel: `Delete ${totalCount} ${totalCount === 1 ? 'File' : 'Files'}`,
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        // 1. Batch delete Markdown files
        if (markdownIds.length > 0) {
          hasUserMutatedMdRef.current = true;
          const mdSet = new Set(markdownIds);
          const filesToDelete = files.filter(f => mdSet.has(f.id));
          for (const f of filesToDelete) {
            try {
              safeStorage.removeItem(`md_playground_saved_${f.name}`);
              await clearPlaygroundDraft(`md_draft_${f.name}`);
            } catch (e) {}
          }

          const remainingMd = files.filter(f => !mdSet.has(f.id));
          if (remainingMd.length > 0) {
            setFiles(remainingMd);
            setStorageItem('settings', 'md_files_library', remainingMd);
            if (mdSet.has(activeFileId)) {
              setActiveFileId(remainingMd[0].id);
              setStorageItem('settings', 'md_active_file_id', remainingMd[0].id);
            }
          } else {
            const fallbackId = `file-${Date.now()}`;
            const fallbackDoc = {
              id: fallbackId,
              name: 'Untitled.md',
              content: '# Untitled\n\nStart typing your markdown here...',
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setFiles([fallbackDoc]);
            setStorageItem('settings', 'md_files_library', [fallbackDoc]);
            setActiveFileId(fallbackId);
            setStorageItem('settings', 'md_active_file_id', fallbackId);
          }
        }

        // 2. Batch delete Word documents
        if (wordIds.length > 0) {
          hasUserMutatedWordRef.current = true;
          const wordSet = new Set(wordIds);
          const wordDocsToDelete = wordFiles.filter(f => wordSet.has(f.id));
          let remainingWord = [];
          setWordFiles(prev => {
            remainingWord = prev.filter(f => !wordSet.has(f.id));
            setStorageItem('settings', 'docx_files_library', remainingWord);
            return remainingWord;
          });

          for (const docId of wordIds) {
            await removeStorageItem('documents', docId);
          }
          for (const doc of wordDocsToDelete) {
            await clearPlaygroundDraft('word_draft_' + doc.name);
          }

          if (wordSet.has(activeWordId)) {
            if (remainingWord.length > 0) {
              handleSelectWordFile(remainingWord[0].id);
            } else {
              setActiveWordId(null);
              setWordData({ fileName: '', html: '' });
            }
          }
        }

        // 3. Batch delete PowerPoint decks
        if (pptxIds.length > 0) {
          hasUserMutatedPptxRef.current = true;
          const pptxSet = new Set(pptxIds);
          const decksToDelete = pptxFiles.filter(f => pptxSet.has(f.id));
          let remainingPptx = [];
          setPptxFiles(prev => {
            remainingPptx = prev.filter(f => !pptxSet.has(f.id));
            setStorageItem('settings', 'pptx_files_library', remainingPptx);
            return remainingPptx;
          });

          for (const deckId of pptxIds) {
            await removeStorageItem('documents', deckId);
          }
          for (const deck of decksToDelete) {
            await clearPlaygroundDraft('pptx_draft_' + deck.name);
          }

          if (pptxSet.has(activePptxId)) {
            if (remainingPptx.length > 0) {
              handleSelectPptxFile(remainingPptx[0].id);
            } else {
              setActivePptxId(null);
              setPptxData({ fileName: '', slides: [] });
            }
          }
        }

        closeConfirmModal();
      }
    });
  }, [files, activeFileId, wordFiles, activeWordId, handleSelectWordFile, pptxFiles, activePptxId, handleSelectPptxFile, closeConfirmModal]);

  // Rename PowerPoint Deck
  const handleRenamePptxFile = useCallback(async (deckId, newName) => {
    hasUserMutatedPptxRef.current = true;
    setPptxFiles(prev => {
      const next = prev.map(f => f.id === deckId ? { ...f, name: newName, updatedAt: Date.now() } : f);
      setStorageItem('settings', 'pptx_files_library', next);
      return next;
    });
    const stored = await getStorageItem('documents', deckId);
    if (stored) {
      await setStorageItem('documents', deckId, { ...stored, name: newName });
    }
    if (activePptxId === deckId) {
      setPptxData(prev => ({ ...prev, fileName: newName }));
    }
  }, [activePptxId]);

  // Open & Parse PowerPoint (.pptx) file
  const handleOpenPptxFile = useCallback(async (file) => {
    if (!file) return;

    const existing = pptxFiles.find(f => f.name.toLowerCase() === file.name.toLowerCase());

    const proceedParse = async (replace = false) => {
      try {
        await clearPlaygroundDraft('pptx_draft_' + file.name);

        const result = await parsePptxFile(file);
        if (result.success) {
          hasUserMutatedPptxRef.current = true;
          const deckId = (existing && replace) ? existing.id : 'pptx-' + Date.now();
          const folderId = (existing && replace) ? existing.folderId : null;
          const newDeck = { id: deckId, name: file.name, slides: result.slides, format: 'pptx', folderId };

          await setStorageItem('documents', deckId, newDeck);

          const newMeta = {
            id: deckId,
            name: file.name,
            format: 'pptx',
            slideCount: result.slides?.length || 0,
            folderId,
            updatedAt: Date.now(),
          };

          setPptxFiles(prev => {
            const next = (existing && replace)
              ? prev.map(f => f.id === deckId ? newMeta : f)
              : [newMeta, ...prev.filter(f => f.name.toLowerCase() !== file.name.toLowerCase())];
            setStorageItem('settings', 'pptx_files_library', next);
            return next;
          });

          setActivePptxId(deckId);
          setPptxData({ fileName: file.name, slides: result.slides });
          setActiveTool('pptx');
          showInAppAlert(
            (existing && replace)
              ? `Replaced PowerPoint presentation "${file.name}".`
              : `Loaded PowerPoint presentation "${file.name}" with ${result.slides?.length || 0} slides.`,
            'PowerPoint Ready',
            'info'
          );
        } else {
          showInAppAlert(result.error || 'Failed to parse PowerPoint presentation.', 'PowerPoint Error', 'danger');
        }
      } catch (err) {
        showInAppAlert(err.message || 'Error reading PowerPoint file.', 'PowerPoint Error', 'danger');
      }
    };

    if (existing) {
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: file.name,
        message: `A PowerPoint presentation named "${file.name}" already exists. Do you want to replace it?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          proceedParse(true);
        },
        onCancel: () => {
          closeConfirmModal();
        }
      });
      return;
    }

    proceedParse(false);
  }, [pptxFiles, closeConfirmModal]);


  // Load Sample PPTX Deck
  const handleLoadSamplePptx = useCallback(() => {
    setActiveTool('pptx');
    setActivePptxId('sample-pptx-arch');
    const sample = {
      fileName: 'Sample-Architecture-Review.pptx',
      slides: SAMPLE_PRESENTATION_SLIDES
    };
    setPptxData(sample);
  }, []);

  // Format category detector
  const getFileCategory = (name = '') => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.docx')) return 'word';
    if (lower.endsWith('.pptx')) return 'pptx';
    if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) return 'markdown';
    if (lower.endsWith('.pdf')) return 'pdf';
    return 'unsupported';
  };

  // Centralized Format Validator for dropped files
  const validateDroppedFiles = useCallback((fileList) => {
    if (!fileList || fileList.length === 0) return { valid: false };

    const files = Array.from(fileList);

    // Check for PDF format
    const hasPdf = files.some(f => f.name.toLowerCase().endsWith('.pdf'));
    if (hasPdf) {
      showInAppAlert(
        'PDF format is not supported. Please import only Markdown (.md), Word (.docx), or PowerPoint (.pptx) documents.',
        'Format Not Supported',
        'warning'
      );
      return { valid: false };
    }

    // Check for other unsupported formats
    const unsupported = files.filter(f => getFileCategory(f.name) === 'unsupported');
    if (unsupported.length > 0) {
      const names = unsupported.map(f => `"${f.name}"`).slice(0, 3).join(', ');
      showInAppAlert(
        `The file(s) ${names} have an unsupported format. Only .md, .docx, and .pptx documents are supported.`,
        'Format Not Supported',
        'warning'
      );
      return { valid: false };
    }

    // Check for mixed formats among supported formats
    const categories = Array.from(new Set(files.map(f => getFileCategory(f.name))));
    if (categories.length > 1) {
      showInAppAlert(
        'All dropped files must be in the same format (.md, .docx, or .pptx). Mixed formats cannot be imported together.',
        'Mixed Formats Not Allowed',
        'warning'
      );
      return { valid: false };
    }

    return { valid: true, category: categories[0], files };
  }, []);

  // Batch Import Markdown Files
  const handleBatchImportMarkdown = useCallback(async (fileList, targetFolderId = null) => {
    const filesArray = Array.from(fileList);
    const parsedDocs = [];
    const now = Date.now();

    for (let i = 0; i < filesArray.length; i++) {
      const f = filesArray[i];
      try {
        const text = await f.text();
        const lowerName = f.name.toLowerCase();
        const formattedName = lowerName.endsWith('.md') || lowerName.endsWith('.txt') || lowerName.endsWith('.markdown') ? f.name : `${f.name}.md`;
        parsedDocs.push({
          name: formattedName,
          content: text,
        });
      } catch (err) {
        console.error(`Failed to read markdown file "${f.name}":`, err);
      }
    }

    if (parsedDocs.length === 0) return;

    const existingDuplicates = parsedDocs.filter(doc =>
      files.some(f => f.name.toLowerCase() === doc.name.toLowerCase())
    );

    const performImport = async (replaceDuplicates = false) => {
      const docsToProcess = replaceDuplicates
        ? parsedDocs
        : parsedDocs.filter(doc => !files.some(f => f.name.toLowerCase() === doc.name.toLowerCase()));

      if (docsToProcess.length === 0) return;

      hasUserMutatedMdRef.current = true;
      let firstActiveId = null;

      for (const doc of docsToProcess) {
        if (replaceDuplicates) {
          try {
            safeStorage.removeItem(`md_playground_saved_${doc.name}`);
            await clearPlaygroundDraft(`md_draft_${doc.name}`);
          } catch (e) {}
        }
      }

      setFiles(prev => {
        let next = [...prev];
        const newDocsToAdd = [];

        docsToProcess.forEach((doc, idx) => {
          const existingIndex = next.findIndex(f => f.name.toLowerCase() === doc.name.toLowerCase());
          if (existingIndex !== -1 && replaceDuplicates) {
            const existing = next[existingIndex];
            next[existingIndex] = {
              ...existing,
              content: doc.content,
              folderId: targetFolderId !== null ? targetFolderId : existing.folderId,
              updatedAt: now + idx,
            };
            if (!firstActiveId) firstActiveId = existing.id;
          } else if (existingIndex === -1) {
            const newId = `file-${now}-${idx}`;
            newDocsToAdd.push({
              id: newId,
              name: doc.name,
              content: doc.content,
              folderId: targetFolderId || null,
              createdAt: now + idx,
              updatedAt: now + idx,
            });
            if (!firstActiveId) firstActiveId = newId;
          }
        });

        const finalList = [...newDocsToAdd, ...next];
        setStorageItem('settings', 'md_files_library', finalList);
        return finalList;
      });

      if (firstActiveId) {
        setActiveFileId(firstActiveId);
        setStorageItem('settings', 'md_active_file_id', firstActiveId);
        setFileResetToken(t => t + 1);
      }
      setActiveTool('markdown');
      setHasPlaygroundEdits(false);
      showInAppAlert(
        `Successfully imported ${docsToProcess.length} Markdown ${docsToProcess.length === 1 ? 'file' : 'files'}.`,
        'Files Imported',
        'info'
      );
    };

    if (existingDuplicates.length > 0) {
      const isSingle = existingDuplicates.length === 1;
      const dupName = existingDuplicates[0].name;
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: isSingle ? dupName : `${existingDuplicates.length} files`,
        message: isSingle
          ? `A file named "${dupName}" already exists. Do you want to replace it?`
          : `${existingDuplicates.length} files (${existingDuplicates.map(d => `"${d.name}"`).join(', ')}) already exist. Do you want to replace them?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          performImport(true);
        },
        onCancel: () => {
          closeConfirmModal();
          const nonDuplicates = parsedDocs.filter(doc => !files.some(f => f.name.toLowerCase() === doc.name.toLowerCase()));
          if (nonDuplicates.length > 0) {
            performImport(false);
          }
        }
      });
      return;
    }

    performImport(false);
  }, [files, closeConfirmModal]);

  // Batch Import Word Files
  const handleBatchImportWord = useCallback(async (fileList, targetFolderId = null) => {
    const filesArray = Array.from(fileList);
    const duplicates = filesArray.filter(f => wordFiles.some(w => w.name.toLowerCase() === f.name.toLowerCase()));

    const performImport = async (replaceDuplicates = false) => {
      const docsToProcess = replaceDuplicates
        ? filesArray
        : filesArray.filter(f => !wordFiles.some(w => w.name.toLowerCase() === f.name.toLowerCase()));

      if (docsToProcess.length === 0) return;

      const newDocs = [];
      const now = Date.now();

      for (let i = 0; i < docsToProcess.length; i++) {
        const f = docsToProcess[i];
        try {
          await clearPlaygroundDraft('word_draft_' + f.name);
          const result = await parseDocxFile(f);
          if (result.success) {
            const existing = wordFiles.find(w => w.name.toLowerCase() === f.name.toLowerCase());
            const docId = (existing && replaceDuplicates) ? existing.id : `docx-${now}-${i}`;
            const folder = (existing && replaceDuplicates && targetFolderId === null) ? existing.folderId : (targetFolderId || null);

            const docData = { id: docId, name: f.name, html: result.html, format: 'docx', folderId: folder };
            await setStorageItem('documents', docId, docData);

            newDocs.push({
              id: docId,
              name: f.name,
              format: 'docx',
              folderId: folder,
              updatedAt: now + i,
              html: result.html
            });
          }
        } catch (err) {
          console.error(`Failed to parse Word file "${f.name}":`, err);
        }
      }

      if (newDocs.length === 0) return;

      hasUserMutatedWordRef.current = true;
      setWordFiles(prev => {
        let next = [...prev];
        const added = [];
        newDocs.forEach(d => {
          const idx = next.findIndex(w => w.id === d.id || w.name.toLowerCase() === d.name.toLowerCase());
          if (idx !== -1) {
            next[idx] = { id: d.id, name: d.name, format: d.format, folderId: d.folderId, updatedAt: d.updatedAt };
          } else {
            added.push({ id: d.id, name: d.name, format: d.format, folderId: d.folderId, updatedAt: d.updatedAt });
          }
        });
        const finalWordList = [...added, ...next];
        setStorageItem('settings', 'docx_files_library', finalWordList);
        return finalWordList;
      });

      const primaryDoc = newDocs[0];
      setActiveWordId(primaryDoc.id);
      setWordData({ fileName: primaryDoc.name, html: primaryDoc.html });
      setActiveTool('word');
      showInAppAlert(
        `Successfully imported ${newDocs.length} Word ${newDocs.length === 1 ? 'document' : 'documents'}.`,
        'Word Documents Ready',
        'info'
      );
    };

    if (duplicates.length > 0) {
      const isSingle = duplicates.length === 1;
      const dupName = duplicates[0].name;
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: isSingle ? dupName : `${duplicates.length} files`,
        message: isSingle
          ? `A Word document named "${dupName}" already exists. Do you want to replace it?`
          : `${duplicates.length} Word documents (${duplicates.map(d => `"${d.name}"`).join(', ')}) already exist. Do you want to replace them?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          performImport(true);
        },
        onCancel: () => {
          closeConfirmModal();
          const nonDuplicates = filesArray.filter(f => !wordFiles.some(w => w.name.toLowerCase() === f.name.toLowerCase()));
          if (nonDuplicates.length > 0) {
            performImport(false);
          }
        }
      });
      return;
    }

    performImport(false);
  }, [wordFiles, closeConfirmModal]);

  // Batch Import PowerPoint Files
  const handleBatchImportPptx = useCallback(async (fileList, targetFolderId = null) => {
    const filesArray = Array.from(fileList);
    const duplicates = filesArray.filter(f => pptxFiles.some(p => p.name.toLowerCase() === f.name.toLowerCase()));

    const performImport = async (replaceDuplicates = false) => {
      const docsToProcess = replaceDuplicates
        ? filesArray
        : filesArray.filter(f => !pptxFiles.some(p => p.name.toLowerCase() === f.name.toLowerCase()));

      if (docsToProcess.length === 0) return;

      const newDecks = [];
      const now = Date.now();

      for (let i = 0; i < docsToProcess.length; i++) {
        const f = docsToProcess[i];
        try {
          await clearPlaygroundDraft('pptx_draft_' + f.name);
          const result = await parsePptxFile(f);
          if (result.success) {
            const existing = pptxFiles.find(p => p.name.toLowerCase() === f.name.toLowerCase());
            const deckId = (existing && replaceDuplicates) ? existing.id : `pptx-${now}-${i}`;
            const folder = (existing && replaceDuplicates && targetFolderId === null) ? existing.folderId : (targetFolderId || null);

            const deckData = { id: deckId, name: f.name, slides: result.slides, format: 'pptx', folderId: folder };
            await setStorageItem('documents', deckId, deckData);

            newDecks.push({
              id: deckId,
              name: f.name,
              format: 'pptx',
              slideCount: result.slides?.length || 0,
              folderId: folder,
              updatedAt: now + i,
              slides: result.slides,
            });
          }
        } catch (err) {
          console.error(`Failed to parse PowerPoint file "${f.name}":`, err);
        }
      }

      if (newDecks.length === 0) return;

      hasUserMutatedPptxRef.current = true;
      setPptxFiles(prev => {
        let next = [...prev];
        const added = [];
        newDecks.forEach(d => {
          const idx = next.findIndex(p => p.id === d.id || p.name.toLowerCase() === d.name.toLowerCase());
          if (idx !== -1) {
            next[idx] = { id: d.id, name: d.name, format: d.format, slideCount: d.slideCount, folderId: d.folderId, updatedAt: d.updatedAt };
          } else {
            added.push({ id: d.id, name: d.name, format: d.format, slideCount: d.slideCount, folderId: d.folderId, updatedAt: d.updatedAt });
          }
        });
        const finalPptxList = [...added, ...next];
        setStorageItem('settings', 'pptx_files_library', finalPptxList);
        return finalPptxList;
      });

      const primaryDeck = newDecks[0];
      setActivePptxId(primaryDeck.id);
      setPptxData({ fileName: primaryDeck.name, slides: primaryDeck.slides });
      setActiveTool('pptx');
      showInAppAlert(
        `Successfully imported ${newDecks.length} PowerPoint ${newDecks.length === 1 ? 'presentation' : 'presentations'}.`,
        'PowerPoint Ready',
        'info'
      );
    };

    if (duplicates.length > 0) {
      const isSingle = duplicates.length === 1;
      const dupName = duplicates[0].name;
      setConfirmModal({
        isOpen: true,
        title: 'File Already Exists',
        fileName: isSingle ? dupName : `${duplicates.length} files`,
        message: isSingle
          ? `A PowerPoint presentation named "${dupName}" already exists. Do you want to replace it?`
          : `${duplicates.length} PowerPoint presentations (${duplicates.map(d => `"${d.name}"`).join(', ')}) already exist. Do you want to replace them?`,
        confirmLabel: 'Yes, Replace',
        cancelLabel: 'No',
        variant: 'warning',
        onConfirm: () => {
          closeConfirmModal();
          performImport(true);
        },
        onCancel: () => {
          closeConfirmModal();
          const nonDuplicates = filesArray.filter(f => !pptxFiles.some(p => p.name.toLowerCase() === f.name.toLowerCase()));
          if (nonDuplicates.length > 0) {
            performImport(false);
          }
        }
      });
      return;
    }

    performImport(false);
  }, [pptxFiles, closeConfirmModal]);

  // Main Unified Batch Importer
  const handleBatchImportFiles = useCallback((fileList, targetFolderId = null) => {
    const { valid, category, files: validFiles } = validateDroppedFiles(fileList);
    if (!valid || !category || !validFiles) return false;

    if (targetFolderId) {
      const targetFolder = folders.find(f => f.id === targetFolderId);
      if (targetFolder && targetFolder.category !== category) {
        showInAppAlert(
          `Cannot import ${category} files into a ${targetFolder.category} folder. Folders only accept documents of the matching format.`,
          'Category Mismatch',
          'warning'
        );
        return false;
      }
    }

    if (category === 'markdown') {
      handleBatchImportMarkdown(validFiles, targetFolderId);
    } else if (category === 'word') {
      handleBatchImportWord(validFiles, targetFolderId);
    } else if (category === 'pptx') {
      handleBatchImportPptx(validFiles, targetFolderId);
    }
    return true;
  }, [validateDroppedFiles, folders, handleBatchImportMarkdown, handleBatchImportWord, handleBatchImportPptx]);

  // Global file drag-and-drop router across formats (.md, .docx, .pptx)
  useEffect(() => {
    const handleDragOver = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleDrop = (e) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();

      const droppedFiles = e.dataTransfer?.files;
      if (!droppedFiles || droppedFiles.length === 0) return;

      handleBatchImportFiles(droppedFiles);
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [handleBatchImportFiles]);

  const handlePrintPdf = () => {
    printToPdf(fileName.replace(/\.md$/, ''));
  };

  const handleDirectPdfDownload = async () => {
    setIsExportingPdf(true);
    const paperElement = document.getElementById('preview-paper');
    if (paperElement) {
      await downloadDirectPdf(paperElement, fileName.replace(/\.md$/, '') + '.pdf');
    }
    setIsExportingPdf(false);
  };

  const handleExportMarkdown = () => {
    downloadMarkdown(content, fileName);
  };

  const handleExportHtml = () => {
    downloadHtml(html, fileName.replace(/\.md$/, ''));
  };

  return (
    <div id="app-container" className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors overflow-hidden">
      {/* Top Workspace Flex Container */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Universal Categorized File Sidebar */}
        {!isFullscreen && showFileSidebar && (
          <FileSidebar 
            markdownFiles={files}
            activeMarkdownId={activeFile.id}
            onSelectMarkdownFile={(id) => {
              setActiveTool('markdown');
              handleSelectFile(id);
            }}
            onNewMarkdownFile={handleNewFile}
            onRenameMarkdownFile={handleRenameFile}
            onDeleteMarkdownFile={handleDeleteFile}
            onImportMarkdownFile={handleOpenFile}

            wordFiles={wordFiles}
            activeWordId={activeWordId}
            onSelectWordFile={handleSelectWordFile}
            onImportWordFile={handleOpenDocxFile}
            onDeleteWordFile={handleDeleteWordFile}
            onRenameWordFile={handleRenameWordFile}

            pptxFiles={pptxFiles}
            activePptxId={activePptxId}
            onSelectPptxFile={handleSelectPptxFile}
            onImportPptxFile={handleOpenPptxFile}
            onDeletePptxFile={handleDeletePptxFile}
            onRenamePptxFile={handleRenamePptxFile}

            folders={folders}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
            onMoveFileToFolder={handleMoveFileToFolder}
            onBatchDeleteFiles={handleBatchDeleteFiles}
            onBatchImportFiles={handleBatchImportFiles}

            activeTool={activeTool}
            onClose={() => setShowFileSidebar(false)}
            onOpenTools={() => setShowToolsModal(true)}
          />
        )}

        {/* Center Workspace Pane */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {activeTool === 'word' ? (
            <WordViewer 
              html={wordData.html}
              fileName={wordData.fileName}
              theme={theme}
              showFileSidebar={showFileSidebar}
              onToggleSidebar={() => setShowFileSidebar(prev => !prev)}
              onOpenFile={handleOpenDocxFile}
              onLoadSampleWord={handleLoadSampleWord}
              onOpenTools={() => setShowToolsModal(true)}
            />
          ) : activeTool === 'pptx' ? (
            <PptxViewer 
              slides={pptxData.slides}
              fileName={pptxData.fileName}
              theme={theme}
              showFileSidebar={showFileSidebar}
              onToggleSidebar={() => setShowFileSidebar(prev => !prev)}
              onOpenFile={handleOpenPptxFile}
              onLoadSamplePptx={handleLoadSamplePptx}
              onOpenTools={() => setShowToolsModal(true)}
            />
          ) : (
            <>
              {/* Top Navigation Bar for Markdown */}
              {!isFullscreen && (
                <Navbar 
                  fileName={fileName}
                  setFileName={handleFileNameChange}
                  viewMode={viewMode}
                  setViewMode={setViewMode}
                  theme={theme}
                  setTheme={setTheme}
                  isFullscreen={isFullscreen}
                  toggleFullscreen={toggleFullscreen}
                  showToc={showToc}
                  setShowToc={setShowToc}
                  showFileSidebar={showFileSidebar}
                  onToggleSidebar={() => setShowFileSidebar(prev => !prev)}
                  columnWidth={columnWidth}
                  setColumnWidth={setColumnWidth}
                  onNewFile={handleNewFile}
                  onOpenFile={handleOpenFile}
                  onLoadSample={handleLoadSample}
                  onPrintPdf={handlePrintPdf}
                  onDirectPdfDownload={handleDirectPdfDownload}
                  onExportMarkdown={handleExportMarkdown}
                  onExportHtml={handleExportHtml}
                  stats={stats}
                  isExportingPdf={isExportingPdf}
                  activeTool={activeTool}
                  onOpenTools={() => setShowToolsModal(true)}
                />
              )}

              {/* Main Markdown Workspace */}
              <div id="main-content" className="flex-1 flex overflow-hidden relative">
                {/* Editor Pane (when Split or Editor mode) */}
                {!isFullscreen && (viewMode === 'split' || viewMode === 'editor') && (
                  <MarkdownEditor 
                    fileId={activeFile.id}
                    fileResetToken={fileResetToken}
                    content={content}
                    onChange={handleContentChange}
                    onDropFile={handleOpenFile}
                    onDropFiles={handleBatchImportFiles}
                  />
                )}

                {/* Preview / Playground Pane (when Split, Preview, or Playground mode or Fullscreen) */}
                {(isFullscreen || viewMode === 'split' || viewMode === 'preview' || viewMode === 'playground') && (
                  <MarkdownViewer 
                    fileId={activeFile.id}
                    fileResetToken={fileResetToken}
                    html={html}
                    fileName={fileName}
                    theme={theme}
                    setTheme={setTheme}
                    isFullscreen={isFullscreen}
                    toggleFullscreen={toggleFullscreen}
                    columnWidth={columnWidth}
                    setColumnWidth={setColumnWidth}
                    onPrintPdf={handlePrintPdf}
                    onDirectPdfDownload={handleDirectPdfDownload}
                    onDropFile={handleOpenFile}
                    onDropFiles={handleBatchImportFiles}
                    isPlayground={viewMode === 'playground'}
                    onTogglePlayground={() => setViewMode(viewMode === 'playground' ? 'preview' : 'playground')}
                    isExportingPdf={isExportingPdf}
                    onPlaygroundEditsChange={setHasPlaygroundEdits}
                  />
                )}

                {/* Table of Contents Drawer */}
                {!isFullscreen && showToc && (
                  <TableOfContents 
                    toc={toc} 
                    onClose={() => setShowToc(false)} 
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Document Tools Modal Hub */}
      <ToolsModal 
        isOpen={showToolsModal}
        onClose={() => setShowToolsModal(false)}
        activeTool={activeTool}
        onSelectTool={(toolId) => {
          setActiveTool(toolId);
          setShowToolsModal(false);
        }}
        onOpenDocxFile={handleOpenDocxFile}
        onOpenPptxFile={handleOpenPptxFile}
        onOpenMarkdownFile={(file) => {
          const reader = new FileReader();
          reader.onload = (event) => {
            setActiveTool('markdown');
            handleOpenFile(file.name, event.target.result);
          };
          reader.readAsText(file);
        }}
        onLoadSampleWord={handleLoadSampleWord}
        onLoadSamplePptx={handleLoadSamplePptx}
      />

      {/* Global In-App Confirmation / Alert Modal */}
      <ConfirmModal 
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        fileName={confirmModal.fileName}
        message={confirmModal.message}
        confirmLabel={confirmModal.confirmLabel}
        cancelLabel={confirmModal.cancelLabel}
        variant={confirmModal.variant}
        isAlert={confirmModal.isAlert}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => {
          confirmModal.onCancel?.();
          closeConfirmModal();
        }}
      />
    </div>
  );
}
