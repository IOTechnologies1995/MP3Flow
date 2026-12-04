import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { CheckCircle2, Info, X, AlertCircle } from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutAccount,
} from './firebase';
import type {
  BitrateOption,
  ConcurrencyOption,
  ConversionHistoryItem,
  InspectedVideo,
  QueueItem,
  SampleRateOption,
  ToastMessage,
  UserPreferences,
  WorkspaceView,
} from './types';
import { sanitizeField } from './utils/format';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ConverterDeck } from './components/ConverterDeck';
import { QueuePanel } from './components/QueuePanel';
import { HistoryPanel } from './components/HistoryPanel';

const DEFAULT_PREFERENCES: UserPreferences = {
  defaultBitrate: 320,
  defaultSampleRate: 44100,
  normalizeAudio: false,
  maxConcurrency: 2,
};

interface ServerJobPayload {
  id: string;
  sourceType: 'youtube' | 'upload' | 'encoder-preview';
  videoId: string;
  sourceUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  bitrate: BitrateOption;
  sampleRate: SampleRateOption;
  normalize: boolean;
  status: 'queued' | 'fetching' | 'encoding' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  durationSeconds: number;
  fileSizeBytes: number;
  downloadFilename: string;
  downloadUrl: string | null;
  previewUrl: string | null;
  error: string | null;
  errorCode: string | null;
}

function MP3FlowApp() {
  const [activeView, setActiveView] = useState<WorkspaceView>('converter');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Firebase Auth & Profile state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileReady, setProfileReady] = useState(false);

  // Export preferences (synced with Firestore users/{uid} when signed in)
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [selectedBitrate, setSelectedBitrate] = useState<BitrateOption>(320);
  const [selectedSampleRate, setSelectedSampleRate] = useState<SampleRateOption>(44100);
  const [selectedNormalize, setSelectedNormalize] = useState(false);

  // Batch queue state
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);

  // History state (Firestore when signed in, local session fallback when signed out)
  const [cloudHistory, setCloudHistory] = useState<ConversionHistoryItem[]>([]);
  const [localHistory, setLocalHistory] = useState<ConversionHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Session download URLs mapped by history doc ID so freshly completed items download directly
  const [sessionDownloads, setSessionDownloads] = useState<Record<string, string>>({});

  // Toast messages
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Active EventSource connections keyed by queue localId
  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());
  const launchedIdsRef = useRef<Set<string>>(new Set());
  const persistedJobIdsRef = useRef<Set<string>>(new Set());
  const userRef = useRef<User | null>(null);
  const profileReadyRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    profileReadyRef.current = profileReady;
  }, [profileReady]);

  const pushToast = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Ensure user profile doc exists in Firestore before subcollection writes
  const ensureUserProfile = useCallback(async (firebaseUser: User) => {
    const profilePath = `users/${firebaseUser.uid}`;
    const ref = doc(db, 'users', firebaseUser.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        const loaded: UserPreferences = {
          defaultBitrate: ([128, 192, 256, 320].includes(data.defaultBitrate)
            ? data.defaultBitrate
            : 320) as BitrateOption,
          defaultSampleRate: ([44100, 48000].includes(data.defaultSampleRate)
            ? data.defaultSampleRate
            : 44100) as SampleRateOption,
          normalizeAudio: Boolean(data.normalizeAudio),
          maxConcurrency: ([1, 2, 3].includes(data.maxConcurrency)
            ? data.maxConcurrency
            : 2) as ConcurrencyOption,
        };
        setPreferences(loaded);
        setSelectedBitrate(loaded.defaultBitrate);
        setSelectedSampleRate(loaded.defaultSampleRate);
        setSelectedNormalize(loaded.normalizeAudio);
        setProfileReady(true);
        return;
      }

      const displayName = sanitizeField(
        firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'MP3Flow Member',
        120,
        'MP3Flow Member'
      );

      await setDoc(ref, {
        uid: firebaseUser.uid,
        displayName,
        defaultBitrate: DEFAULT_PREFERENCES.defaultBitrate,
        defaultSampleRate: DEFAULT_PREFERENCES.defaultSampleRate,
        normalizeAudio: DEFAULT_PREFERENCES.normalizeAudio,
        maxConcurrency: DEFAULT_PREFERENCES.maxConcurrency,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setProfileReady(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, profilePath);
    }
  }, []);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (firebaseUser) {
        setProfileReady(false);
        void ensureUserProfile(firebaseUser).catch((err) => {
          console.error('Failed to sync profile:', err);
        });
      } else {
        setProfileReady(false);
        setCloudHistory([]);
      }
    });
    return () => unsub();
  }, [ensureUserProfile]);

  // Subscribe to Firestore conversion history ONLY when authenticated
  useEffect(() => {
    if (authLoading || !user) {
      setHistoryLoading(false);
      return;
    }

    setHistoryLoading(true);
    const historyPath = `users/${user.uid}/conversions`;
    const q = query(
      collection(db, 'users', user.uid, 'conversions'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const records: ConversionHistoryItem[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const createdTs = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
          const updatedTs = d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : createdTs;
          return {
            id: docSnap.id,
            userId: String(d.userId ?? user.uid),
            videoId: String(d.videoId ?? ''),
            sourceUrl: String(d.sourceUrl ?? ''),
            sourceType: (d.sourceType ?? 'youtube') as ConversionHistoryItem['sourceType'],
            title: String(d.title ?? 'Untitled Track'),
            author: String(d.author ?? 'Unknown'),
            thumbnailUrl: String(d.thumbnailUrl ?? ''),
            bitrate: Number(d.bitrate ?? 320) as BitrateOption,
            sampleRate: Number(d.sampleRate ?? 44100) as SampleRateOption,
            normalize: Boolean(d.normalize),
            durationSeconds: Number(d.durationSeconds ?? 0),
            fileSizeBytes: Number(d.fileSizeBytes ?? 0),
            downloadCount: Number(d.downloadCount ?? 0),
            status: d.status === 'archived' ? 'archived' : 'completed',
            createdAtMs: createdTs,
            updatedAtMs: updatedTs,
          };
        });
        setCloudHistory(records);
        setHistoryLoading(false);
      },
      (error) => {
        setHistoryLoading(false);
        handleFirestoreError(error, OperationType.LIST, historyPath);
      }
    );

    return () => unsub();
  }, [authLoading, user]);

  // Cleanup SSE streams on unmount
  useEffect(() => {
    const sources = eventSourcesRef.current;
    return () => {
      for (const es of sources.values()) {
        es.close();
      }
      sources.clear();
    };
  }, []);

  // Persist user preferences changes to Firestore if signed in
  const handleUpdatePreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        if (patch.defaultBitrate !== undefined) setSelectedBitrate(patch.defaultBitrate);
        if (patch.defaultSampleRate !== undefined) setSelectedSampleRate(patch.defaultSampleRate);
        if (patch.normalizeAudio !== undefined) setSelectedNormalize(patch.normalizeAudio);
        return next;
      });

      const currentUser = userRef.current;
      if (currentUser && profileReadyRef.current) {
        const profilePath = `users/${currentUser.uid}`;
        void updateDoc(doc(db, 'users', currentUser.uid), {
          ...patch,
          updatedAt: serverTimestamp(),
        }).catch((error) => {
          handleFirestoreError(error, OperationType.UPDATE, profilePath);
        });
      }
    },
    []
  );

  // Persist completed job to Firestore (or local session history when signed out)
  const recordCompletedConversion = useCallback(
    async (localId: string, payload: ServerJobPayload) => {
      if (persistedJobIdsRef.current.has(payload.id)) return;
      persistedJobIdsRef.current.add(payload.id);

      const safeDocId = `conv_${payload.id.replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 64);
      const safeVideoId = payload.videoId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'track';
      const safeTitle = sanitizeField(payload.title, 180, 'Untitled Track');
      const safeAuthor = sanitizeField(payload.author, 100, 'YouTube');
      const safeSourceUrl = sanitizeField(payload.sourceUrl, 300, `https://www.youtube.com/watch?v=${safeVideoId}`);
      const safeThumbnail = payload.thumbnailUrl ? sanitizeField(payload.thumbnailUrl, 300, '') : '';
      const clampedDuration = Math.max(0, Math.min(21600, Math.round(payload.durationSeconds || 0)));
      const clampedSize = Math.max(0, Math.min(500_000_000, Math.round(payload.fileSizeBytes || 0)));

      if (payload.downloadUrl) {
        setSessionDownloads((prev) => ({ ...prev, [safeDocId]: payload.downloadUrl! }));
      }

      setQueue((prev) =>
        prev.map((item) => (item.localId === localId ? { ...item, historyDocId: safeDocId } : item))
      );

      const currentUser = userRef.current;
      if (currentUser && profileReadyRef.current) {
        const path = `users/${currentUser.uid}/conversions/${safeDocId}`;
        try {
          await setDoc(doc(db, 'users', currentUser.uid, 'conversions', safeDocId), {
            userId: currentUser.uid,
            videoId: safeVideoId,
            sourceUrl: safeSourceUrl,
            sourceType: payload.sourceType,
            title: safeTitle,
            author: safeAuthor,
            thumbnailUrl: safeThumbnail,
            bitrate: payload.bitrate,
            sampleRate: payload.sampleRate,
            normalize: Boolean(payload.normalize),
            durationSeconds: clampedDuration,
            fileSizeBytes: clampedSize,
            downloadCount: 0,
            status: 'completed',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      } else {
        const localEntry: ConversionHistoryItem = {
          id: safeDocId,
          userId: 'local-session',
          videoId: safeVideoId,
          sourceUrl: safeSourceUrl,
          sourceType: payload.sourceType,
          title: safeTitle,
          author: safeAuthor,
          thumbnailUrl: safeThumbnail,
          bitrate: payload.bitrate,
          sampleRate: payload.sampleRate,
          normalize: Boolean(payload.normalize),
          durationSeconds: clampedDuration,
          fileSizeBytes: clampedSize,
          downloadCount: 0,
          status: 'completed',
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          sessionDownloadUrl: payload.downloadUrl,
        };
        setLocalHistory((prev) => [localEntry, ...prev]);
      }
    },
    []
  );

  // Launch a single queued job against the backend API and attach SSE live progress stream
  const startServerJob = useCallback(
    async (item: QueueItem) => {
      try {
        let response: Response;
        if (item.sourceType === 'upload' && item.file) {
          response = await fetch('/api/convert-upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-File-Name': encodeURIComponent(item.file.name),
              'X-Bitrate': String(item.bitrate),
              'X-Sample-Rate': String(item.sampleRate),
              'X-Normalize': String(item.normalize),
            },
            body: item.file,
          });
        } else {
          response = await fetch('/api/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: item.sourceUrl,
              bitrate: item.bitrate,
              sampleRate: item.sampleRate,
              normalize: item.normalize,
              mode: item.sourceType === 'encoder-preview' ? 'encoder-preview' : 'youtube',
              title: item.title,
              author: item.author,
              durationSeconds: item.durationSeconds,
            }),
          });
        }

        const data = (await response.json()) as ServerJobPayload & { error?: string };
        if (!response.ok) {
          throw new Error(data.error || 'Failed to start conversion job.');
        }

        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  serverJobId: data.id,
                  status: data.status,
                  stage: data.stage,
                  progress: data.progress,
                  title: data.title || q.title,
                  author: data.author || q.author,
                  thumbnailUrl: data.thumbnailUrl || q.thumbnailUrl,
                  updatedAt: Date.now(),
                }
              : q
          )
        );

        // Open real-time SSE progress stream
        const existingEs = eventSourcesRef.current.get(item.localId);
        if (existingEs) existingEs.close();

        const es = new EventSource(`/api/jobs/${data.id}/events`);
        eventSourcesRef.current.set(item.localId, es);

        es.onmessage = (event) => {
          try {
            const update = JSON.parse(event.data) as ServerJobPayload;
            setQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? {
                      ...q,
                      serverJobId: update.id,
                      sourceType: update.sourceType,
                      title: update.title || q.title,
                      author: update.author || q.author,
                      thumbnailUrl: update.thumbnailUrl || q.thumbnailUrl,
                      status: update.status,
                      stage: update.stage,
                      progress: update.progress,
                      durationSeconds: update.durationSeconds || q.durationSeconds,
                      fileSizeBytes: update.fileSizeBytes || q.fileSizeBytes,
                      downloadFilename: update.downloadFilename,
                      downloadUrl: update.downloadUrl,
                      previewUrl: update.previewUrl,
                      error: update.error,
                      errorCode: update.errorCode,
                      updatedAt: Date.now(),
                    }
                  : q
              )
            );

            if (update.status === 'completed') {
              es.close();
              eventSourcesRef.current.delete(item.localId);
              void recordCompletedConversion(item.localId, update);
              pushToast('success', `Ready: ${update.title} (${update.bitrate} kbps MP3)`);
            } else if (update.status === 'failed' || update.status === 'cancelled') {
              es.close();
              eventSourcesRef.current.delete(item.localId);
            }
          } catch {
            // ignore malformed SSE packet
          }
        };

        es.onerror = () => {
          es.close();
          eventSourcesRef.current.delete(item.localId);
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach conversion server.';
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'failed',
                  stage: 'Conversion failed',
                  error: message,
                  updatedAt: Date.now(),
                }
              : q
          )
        );
      }
    },
    [pushToast, recordCompletedConversion]
  );

  // Batch Queue Concurrency Scheduler
  useEffect(() => {
    if (queuePaused) return;
    const runningCount = queue.filter(
      (i) => i.status === 'queued' || i.status === 'fetching' || i.status === 'encoding'
    ).length;

    const availableSlots = preferences.maxConcurrency - runningCount;
    if (availableSlots <= 0) return;

    const waitingItems = queue.filter(
      (i) => i.status === 'waiting' && !launchedIdsRef.current.has(i.localId)
    );
    if (waitingItems.length === 0) return;

    const toLaunch = waitingItems.slice(0, availableSlots);
    for (const item of toLaunch) {
      launchedIdsRef.current.add(item.localId);
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: 'queued', stage: 'Connecting to encoder', progress: 3 }
            : q
        )
      );
      void startServerJob(item);
    }
  }, [queue, queuePaused, preferences.maxConcurrency, startServerJob]);

  // Enqueue single YouTube URL
  const handleEnqueueSingle = useCallback(
    (
      url: string,
      inspected: InspectedVideo | null,
      options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
    ) => {
      const localId = crypto.randomUUID();
      const videoId = inspected?.videoId || url.split('v=')[1]?.slice(0, 11) || 'youtube';
      const newItem: QueueItem = {
        localId,
        sourceType: 'youtube',
        videoId,
        sourceUrl: inspected?.canonicalUrl || url,
        title: inspected?.title || `YouTube Video (${videoId})`,
        author: inspected?.author || 'YouTube',
        thumbnailUrl: inspected?.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        bitrate: options.bitrate,
        sampleRate: options.sampleRate,
        normalize: options.normalize,
        status: 'waiting',
        stage: 'Waiting in queue',
        progress: 0,
        durationSeconds: inspected?.durationSeconds || 0,
        fileSizeBytes: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setQueue((prev) => [newItem, ...prev]);
      setFocusedJobId(localId);
      setQueuePaused(false);
    },
    []
  );

  // Enqueue batch of YouTube URLs
  const handleEnqueueBatch = useCallback(
    (
      entries: { videoId: string; url: string }[],
      options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
    ) => {
      const now = Date.now();
      const created: QueueItem[] = entries.map((entry, idx) => ({
        localId: crypto.randomUUID(),
        sourceType: 'youtube',
        videoId: entry.videoId,
        sourceUrl: entry.url,
        title: `YouTube Video (${entry.videoId})`,
        author: 'YouTube',
        thumbnailUrl: `https://i.ytimg.com/vi/${entry.videoId}/hqdefault.jpg`,
        bitrate: options.bitrate,
        sampleRate: options.sampleRate,
        normalize: options.normalize,
        status: 'waiting',
        stage: 'Waiting in batch queue',
        progress: 0,
        durationSeconds: 0,
        fileSizeBytes: 0,
        createdAt: now + idx,
        updatedAt: now + idx,
      }));
      setQueue((prev) => [...created, ...prev]);
      if (created[0]) setFocusedJobId(created[0].localId);
      setQueuePaused(false);
      pushToast('info', `Added ${created.length} tracks to the batch queue.`);
    },
    [pushToast]
  );

  // Enqueue local media upload files
  const handleEnqueueUpload = useCallback(
    (
      files: File[],
      options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
    ) => {
      const now = Date.now();
      const created: QueueItem[] = files.map((file, idx) => {
        const id = crypto.randomUUID();
        const title = file.name.replace(/\.[^.]+$/, '') || 'Local Audio Track';
        return {
          localId: id,
          sourceType: 'upload',
          videoId: `local-${id.slice(0, 8)}`,
          sourceUrl: `local://${file.name}`,
          title,
          author: 'Local File',
          thumbnailUrl: '',
          bitrate: options.bitrate,
          sampleRate: options.sampleRate,
          normalize: options.normalize,
          status: 'waiting',
          stage: 'Ready to upload & encode',
          progress: 0,
          durationSeconds: 0,
          fileSizeBytes: 0,
          file,
          createdAt: now + idx,
          updatedAt: now + idx,
        };
      });
      setQueue((prev) => [...created, ...prev]);
      if (created[0]) setFocusedJobId(created[0].localId);
      setQueuePaused(false);
      pushToast('info', `Queued ${created.length} local media ${created.length === 1 ? 'file' : 'files'} for MP3 encoding.`);
    },
    [pushToast]
  );

  // Retry failed item (optionally in explicit LAME encoder preview mode)
  const handleRetryItem = useCallback(
    (localId: string, mode?: 'youtube' | 'encoder-preview') => {
      launchedIdsRef.current.delete(localId);
      setQueue((prev) =>
        prev.map((q) => {
          if (q.localId !== localId) return q;
          return {
            ...q,
            sourceType: mode ?? (q.sourceType === 'upload' ? 'upload' : 'youtube'),
            status: 'waiting',
            stage: mode === 'encoder-preview' ? 'Queued for LAME encoder preview' : 'Queued for retry',
            progress: 0,
            error: null,
            errorCode: null,
            updatedAt: Date.now(),
          };
        })
      );
      setFocusedJobId(localId);
      setQueuePaused(false);
    },
    []
  );

  // Cancel or remove item from queue
  const handleRemoveItem = useCallback((localId: string) => {
    const es = eventSourcesRef.current.get(localId);
    if (es) {
      es.close();
      eventSourcesRef.current.delete(localId);
    }
    launchedIdsRef.current.delete(localId);

    setQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.serverJobId) {
        void fetch(`/api/jobs/${target.serverJobId}`, { method: 'DELETE' }).catch(() => {});
      }
      return prev.filter((i) => i.localId !== localId);
    });

    setFocusedJobId((prev) => (prev === localId ? null : prev));
  }, []);

  const handleClearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((i) => i.status !== 'completed' && i.status !== 'failed'));
  }, []);

  const handleApplyBitrateToWaiting = useCallback(
    (bitrate: BitrateOption) => {
      setQueue((prev) =>
        prev.map((item) => (item.status === 'waiting' ? { ...item, bitrate } : item))
      );
      pushToast('info', `Updated waiting queue items to ${bitrate} kbps.`);
    },
    [pushToast]
  );

  // Increment Firestore download counter and trigger real browser file download
  const triggerFileDownload = useCallback(
    (downloadUrl: string, historyDocId?: string) => {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = '';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      if (historyDocId && userRef.current) {
        const record = cloudHistory.find((h) => h.id === historyDocId);
        if (record && record.status !== 'archived') {
          const path = `users/${userRef.current.uid}/conversions/${historyDocId}`;
          void updateDoc(doc(db, 'users', userRef.current.uid, 'conversions', historyDocId), {
            downloadCount: record.downloadCount + 1,
            updatedAt: serverTimestamp(),
          }).catch((error) => {
            handleFirestoreError(error, OperationType.UPDATE, path);
          });
        }
      } else if (historyDocId && !userRef.current) {
        setLocalHistory((prev) =>
          prev.map((h) =>
            h.id === historyDocId ? { ...h, downloadCount: h.downloadCount + 1 } : h
          )
        );
      }
    },
    [cloudHistory]
  );

  const handleDownloadQueueItem = useCallback(
    (item: QueueItem) => {
      if (!item.downloadUrl) return;
      triggerFileDownload(item.downloadUrl, item.historyDocId);
    },
    [triggerFileDownload]
  );

  const handleDownloadAllReady = useCallback(() => {
    const ready = queue.filter((i) => i.status === 'completed' && i.downloadUrl);
    ready.forEach((item, idx) => {
      setTimeout(() => {
        if (item.downloadUrl) {
          triggerFileDownload(item.downloadUrl, item.historyDocId);
        }
      }, idx * 350);
    });
  }, [queue, triggerFileDownload]);

  // History Actions
  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      pushToast('success', 'Signed in with Google. Your conversion history is now synced.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      if (!msg.includes('popup-closed-by-user')) {
        pushToast('error', 'Unable to complete Google sign-in.');
      }
    }
  }, [pushToast]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutAccount();
      pushToast('info', 'Signed out of MP3Flow.');
    } catch {
      pushToast('error', 'Unable to sign out right now.');
    }
  }, [pushToast]);

  const handleReconvertHistory = useCallback(
    (item: ConversionHistoryItem) => {
      if (item.sourceType === 'upload') return;
      const localId = crypto.randomUUID();
      const newJob: QueueItem = {
        localId,
        sourceType: item.sourceType === 'encoder-preview' ? 'encoder-preview' : 'youtube',
        videoId: item.videoId,
        sourceUrl: item.sourceUrl,
        title: item.title,
        author: item.author,
        thumbnailUrl: item.thumbnailUrl,
        bitrate: selectedBitrate,
        sampleRate: selectedSampleRate,
        normalize: selectedNormalize,
        status: 'waiting',
        stage: 'Queued for re-export',
        progress: 0,
        durationSeconds: item.durationSeconds,
        fileSizeBytes: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setQueue((prev) => [newJob, ...prev]);
      setFocusedJobId(localId);
      setQueuePaused(false);
      setActiveView('converter');
      pushToast('info', `Queued "${item.title}" at ${selectedBitrate} kbps.`);
    },
    [selectedBitrate, selectedSampleRate, selectedNormalize, pushToast]
  );

  const handleRenameHistory = useCallback(
    async (item: ConversionHistoryItem, newTitle: string) => {
      const clean = sanitizeField(newTitle, 180, item.title);
      if (user) {
        const path = `users/${user.uid}/conversions/${item.id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversions', item.id), {
            title: clean,
            updatedAt: serverTimestamp(),
          });
          pushToast('success', 'Track title updated.');
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      } else {
        setLocalHistory((prev) =>
          prev.map((h) => (h.id === item.id ? { ...h, title: clean } : h))
        );
      }
    },
    [user, pushToast]
  );

  const handleArchiveHistory = useCallback(
    async (item: ConversionHistoryItem) => {
      if (!user) return;
      const path = `users/${user.uid}/conversions/${item.id}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'conversions', item.id), {
          status: 'archived',
          updatedAt: serverTimestamp(),
        });
        pushToast('info', 'History entry archived.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, pushToast]
  );

  const handleDeleteHistory = useCallback(
    async (item: ConversionHistoryItem) => {
      if (user) {
        const path = `users/${user.uid}/conversions/${item.id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'conversions', item.id));
          pushToast('info', 'Removed from account history.');
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setLocalHistory((prev) => prev.filter((h) => h.id !== item.id));
      }
    },
    [user, pushToast]
  );

  const handleCopyUrl = useCallback(
    async (url: string) => {
      try {
        await navigator.clipboard.writeText(url);
        pushToast('info', 'YouTube URL copied to clipboard.');
      } catch {
        pushToast('error', 'Unable to copy URL.');
      }
    },
    [pushToast]
  );

  // Merge cloud or local history with ephemeral session download URLs
  const displayHistory = useMemo(() => {
    const base = user ? cloudHistory : localHistory;
    return base.map((item) => ({
      ...item,
      sessionDownloadUrl: sessionDownloads[item.id] ?? item.sessionDownloadUrl ?? null,
    }));
  }, [user, cloudHistory, localHistory, sessionDownloads]);

  const activeJob = useMemo(() => {
    if (focusedJobId) {
      const found = queue.find((q) => q.localId === focusedJobId);
      if (found) return found;
    }
    return (
      queue.find((q) => q.status === 'encoding' || q.status === 'fetching') ||
      queue[0] ||
      null
    );
  }, [queue, focusedJobId]);

  const activeEncodingCount = queue.filter(
    (i) => i.status === 'queued' || i.status === 'fetching' || i.status === 'encoding'
  ).length;

  return (
    <div className="min-h-screen bg-[#0B0D10] text-slate-100 flex">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        queueCount={queue.length}
        activeCount={activeEncodingCount}
        historyCount={displayHistory.length}
        preferences={preferences}
        onUpdatePreferences={handleUpdatePreferences}
        user={user}
        authLoading={authLoading}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeView={activeView}
          onSelectView={setActiveView}
          user={user}
          authLoading={authLoading}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-10">
          {activeView === 'converter' && (
            <>
              <ConverterDeck
                bitrate={selectedBitrate}
                sampleRate={selectedSampleRate}
                normalize={selectedNormalize}
                onChangeBitrate={setSelectedBitrate}
                onChangeSampleRate={setSelectedSampleRate}
                onToggleNormalize={() => setSelectedNormalize((v) => !v)}
                onEnqueueSingle={handleEnqueueSingle}
                onEnqueueBatch={handleEnqueueBatch}
                onEnqueueUpload={handleEnqueueUpload}
                activeJob={activeJob}
                onDownloadItem={handleDownloadQueueItem}
                onRetryItem={handleRetryItem}
                onCancelItem={handleRemoveItem}
              />

              <QueuePanel
                items={queue}
                paused={queuePaused}
                maxConcurrency={preferences.maxConcurrency}
                defaultBitrate={selectedBitrate}
                defaultSampleRate={selectedSampleRate}
                defaultNormalize={selectedNormalize}
                compact
                onTogglePause={() => setQueuePaused((p) => !p)}
                onChangeConcurrency={(val) => handleUpdatePreferences({ maxConcurrency: val })}
                onApplyBitrateToWaiting={handleApplyBitrateToWaiting}
                onDownloadItem={handleDownloadQueueItem}
                onDownloadAllReady={handleDownloadAllReady}
                onRetryItem={handleRetryItem}
                onRemoveItem={handleRemoveItem}
                onClearCompleted={handleClearCompleted}
                onSelectActiveItem={(id) => setFocusedJobId(id)}
                onViewFullQueue={() => setActiveView('queue')}
              />
            </>
          )}

          {activeView === 'queue' && (
            <QueuePanel
              items={queue}
              paused={queuePaused}
              maxConcurrency={preferences.maxConcurrency}
              defaultBitrate={selectedBitrate}
              defaultSampleRate={selectedSampleRate}
              defaultNormalize={selectedNormalize}
              onTogglePause={() => setQueuePaused((p) => !p)}
              onChangeConcurrency={(val) => handleUpdatePreferences({ maxConcurrency: val })}
              onApplyBitrateToWaiting={handleApplyBitrateToWaiting}
              onDownloadItem={handleDownloadQueueItem}
              onDownloadAllReady={handleDownloadAllReady}
              onRetryItem={handleRetryItem}
              onRemoveItem={handleRemoveItem}
              onClearCompleted={handleClearCompleted}
              onSelectActiveItem={(id) => {
                setFocusedJobId(id);
                setActiveView('converter');
              }}
              onEnqueueBatch={handleEnqueueBatch}
            />
          )}

          {activeView === 'history' && (
            <HistoryPanel
              user={user}
              authLoading={authLoading}
              historyLoading={historyLoading}
              items={displayHistory}
              onSignIn={() => void handleSignIn()}
              onReconvert={handleReconvertHistory}
              onDownloadCached={(item) => {
                if (item.sessionDownloadUrl) {
                  triggerFileDownload(item.sessionDownloadUrl, item.id);
                }
              }}
              onRenameItem={handleRenameHistory}
              onArchiveItem={handleArchiveHistory}
              onDeleteItem={handleDeleteHistory}
              onCopyUrl={(url) => void handleCopyUrl(url)}
            />
          )}
        </main>
      </div>

      {/* Subtle Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)]"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#181E27] border border-white/12 text-xs text-slate-100 shadow-lg"
            >
              <span className="flex items-center gap-2 min-w-0">
                {toast.tone === 'success' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                {toast.tone === 'error' && (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                {toast.tone === 'info' && <Info className="w-4 h-4 text-amber-400 shrink-0" />}
                <span className="truncate">{toast.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-200 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MP3FlowApp />
    </ErrorBoundary>
  );
}
