import { useEffect, useMemo, useState } from 'react';
import { dataJson } from '@/utils/dataStore';
import { loadDraftFile, type DraftFile } from '@/utils/draftInfo';
import type { BioFile } from '@/utils/bioInfo';
import { loadClubRoster, type ClubRosterFile } from '@/utils/clubSeason';
import { loadHonours, loadInk, loadStreaks } from '@/utils/seasonBoards';
import type { GamePlayer } from '../gameUtils';
import { buildBank, type Bank, type CaseFiles } from './bank';
import { ptYear } from '@/utils/tz';

/** The club-season files run from 1999 to the season in progress */
const FIRST_SEASON = 1999;

let job: Promise<CaseFiles> | null = null;
const loadFiles = (): Promise<CaseFiles> =>
  (job ??= (async () => {
    const last = ptYear() + 1;
    const years = Array.from({ length: last - FIRST_SEASON + 1 }, (_, i) => FIRST_SEASON + i);
    const [draft, bio, honours, ink, streaks, rosters] = await Promise.all([
      loadDraftFile() as Promise<DraftFile | null>,
      dataJson<BioFile>('data/nfl/bio.json').catch(() => null),
      loadHonours(),
      loadInk(),
      loadStreaks(),
      Promise.all(years.map((y) => loadClubRoster(y))),
    ]);
    return { draft, bio, honours, ink, streaks, rosters: rosters.filter((r): r is ClubRosterFile => !!r) };
  })());

/** The fact bank over the arcade's player pool; null while the files load (or when the club files are missing). */
export const useCaseBank = (players: GamePlayer[], values: Map<string, number>): Bank | null => {
  const [files, setFiles] = useState<CaseFiles | null>(null);
  useEffect(() => {
    let live = true;
    void loadFiles().then((f) => live && setFiles(f));
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => (files && files.rosters.length && players.length ? buildBank(players, values, files) : null), [files, players, values]);
};
