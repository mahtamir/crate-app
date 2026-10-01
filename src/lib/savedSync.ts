// Makes a tester's saved tracks follow their login. Runs once each time the app opens:
//
//  - First time this browser syncs for this person (or a change earlier never reached the server):
//    upload what's in the browser, merge, and take the merged result. Nothing already saved here is
//    lost - it is how saves made before this existed reach the server.
//  - Every other time: the server's list is the truth, so a save made on another browser appears here.
//
// If the server can't be reached the browser keeps showing its own list; nothing is wiped.
import axios from 'axios';
import { getSavedItems, replaceSavedFromServer, type SavedTrackItem } from './collections';
import { getDislikes, replaceDislikes } from './votes';
import { readSyncState, writeSyncState } from './savedPush';

const UPLOAD_CHUNK = 100;

export async function syncSavedWithServer(deviceId: string): Promise<void> {
  const state = readSyncState();
  const needsUpload = state.deviceId !== deviceId || state.dirty;
  try {
    let items: SavedTrackItem[];
    let dislikes: string[];
    if (needsUpload) {
      const local = getSavedItems();
      const localDislikes = getDislikes();
      let merged: { items: SavedTrackItem[]; dislikes: string[] } | null = null;
      // Uploaded in chunks so a big list never hits a request size limit; the last answer is the full union
      for (let i = 0; i === 0 || i < Math.max(local.length, localDislikes.length); i += UPLOAD_CHUNK) {
        const res = await axios.post('/api/saved/merge', {
          deviceId,
          items: local.slice(i, i + UPLOAD_CHUNK),
          dislikes: localDislikes.slice(i, i + UPLOAD_CHUNK),
        });
        merged = res.data;
      }
      items = merged?.items ?? [];
      dislikes = merged?.dislikes ?? [];
    } else {
      const res = await axios.get('/api/saved', { params: { deviceId } });
      items = res.data.items ?? [];
      dislikes = res.data.dislikes ?? [];
    }
    replaceSavedFromServer(items);
    replaceDislikes(dislikes);
    writeSyncState({ deviceId, dirty: false });
  } catch {
    // Offline or server busy: keep what this browser has and try again next time the app opens
  }
}
