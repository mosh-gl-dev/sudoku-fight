import {
  type MyRoom,
  type PublicRoomCard as Card,
  type PublicRoomsQuery,
  type PublicRoomsResponse,
  ROOM_RULES,
  type RoomEntryOptions,
  type RoomGateLimit,
  type RoomGateRefusal,
  type RoomsProblem,
  type RoomsResult,
  type RoomTicket,
  type RoomVisibility,
  type VisitedRoom,
} from '@sudoku-fight/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../../components/Icon';
import { ltr } from '../../../components/player/format';
import { BottomNav, type NavTab } from '../../../components/ui/BottomNav';
import { Button } from '../../../components/ui/Button';
import { Sheet } from '../../../components/ui/Sheet';
import { SkeletonCard, SkeletonGroup } from '../../../components/ui/Skeleton';
import { StateView } from '../../../components/ui/StateView';
import { Text } from '../../../components/ui/Text';
import { ROOMS_UI } from '../../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../../theme';
import { isolateName } from '../../game/hit/hitModel';
import { InRoomDialog } from '../InRoomDialog';
import {
  codeText,
  type InRoomQuestion,
  inRoomQuestionOf,
  visitedRowOf,
  visitedTapToast,
} from '../roomsModel';
import { gameTypeName, gateLimitText } from '../settingsModel';
import { VisitedRooms, type VisitedState } from '../VisitedRooms';
import { PublicRoomCard } from './PublicRoomCard';
import {
  appendPage,
  cardModelOf,
  gateGapOf,
  joinRefusalOf,
  type ListFilter,
  listKindOf,
  mergeRefresh,
  myRoomLineInput,
  myRoomLineOf,
  NO_FILTER,
  queryOf,
  refreshLimitOf,
  type SearchTerm,
  searchTermOf,
  TYPE_CHIPS,
  type TypeChip,
} from './roomsTabModel';

type Entry = (opts?: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;

export interface RoomsTabScreenProps {
  /** GET /v1/rooms/mine (the title's line, and whether "ציבורי" is open to me: the empty state's button). */
  loadMine: () => Promise<RoomsResult<MyRoom | null>>;
  /** My own room while I am in it (the store's view): its count, at once. */
  inMine: { members: number; visibility: RoomVisibility } | null;
  loadVisited: () => Promise<RoomsResult<VisitedRoom[]>>;
  removeVisited: (roomId: string) => Promise<RoomsResult<void>>;
  /** GET /v1/rooms/public; `report` as RemoteRoomHost.publicRooms (rooms_list, rooms_search). */
  loadList: (
    query: PublicRoomsQuery,
    report?: 'list' | 'search',
  ) => Promise<RoomsResult<PublicRoomsResponse>>;
  joinPublic: (roomId: string, opts?: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;
  joinVisited: (roomId: string, opts?: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;
  joinCode: (code: string, opts?: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;
  /** The app's language ("השפה שלי"). */
  appLanguage: string;
  offline: boolean;
  /** The tab is the screen in front and the app in the foreground: only then the list refreshes (DEC-36). */
  live: boolean;
  /** "כנס לחדר": my own room's table. */
  onEnterMine: () => void;
  /** "הצטרף עם קוד": the code screen. */
  onJoinWithCode: () => void;
  /** An entry succeeded: the table. */
  onJoined: () => void;
  /** The empty state's "פתח את החדר שלך לציבור": my room, then its settings. */
  onOpenPublic: () => void;
  onPlayRanked: () => void;
  /** "אמת עכשיו". */
  onVerifyEmail: () => void;
  onTab: (tab: NavTab) => void;
  toast: (message: string, icon?: IconName) => void;
  settings?: Pick<typeof ROOMS_UI, 'listRefreshMs' | 'searchDebounceMs' | 'visitedMaxRows'>;
}

type ListState = {
  cards: Card[];
  nextCursor: string | null;
  total: number;
  loading: boolean;
  error: boolean;
  /** The list as the last refresh read it, behind the pill (null: nothing new), and its next page. */
  latest: Card[] | null;
  latestCursor: string | null;
  newCount: number;
  more: boolean;
};

const EMPTY_LIST: ListState = {
  cards: [],
  nextCursor: null,
  total: 0,
  loading: true,
  error: false,
  latest: null,
  latestCursor: null,
  newCount: 0,
  more: false,
};

/** What a refusal opened: the not-eligible sheet ([R12]), the email sheet, or the one-place question (9.7). */
type Sheet_ =
  | {
      kind: 'gate';
      card: Card | null;
      refusal: RoomGateRefusal | null;
      /** A visited row's "החדר של Dana" (it has no card); else the card's, or the sheet's own title. */
      title?: string;
      /** A visited row's room limits (VisitedRoom.limits, D202): the card's gate, when there is no card. */
      limits?: readonly RoomGateLimit[];
    }
  | { kind: 'email' }
  | null;
type GateSheet = Extract<Sheet_, { kind: 'gate' }>;

/**
 * The Rooms tab (rooms spec 10 [R19, R22–R25, R57, R64]; stage 20; board rooms-4-tab.png, refreshed 29.11.2026),
 * shown only with the public rooms on. From the top: "חדרים" with my room's state under it, the pair "כנס לחדר"
 * (gold, the screen's one) and "הצטרף עם קוד" (slate, skewed with it: D130); "חדרים שהייתי בהם" (the open rooms: the
 * ones I can enter first, then dimmed the full ones and the gated ones with their requirement, whose tap opens the
 * not-eligible sheet: D202; folded away while searching); "חדרים ציבוריים": the search (an owner's name, or a
 * code: "הצטרף עם הקוד" above the names), the game type's chips and two toggles; then the cards, 20 a page, read again every 10 s while
 * the tab is in front (in place: a new room waits behind the pill "⁦3⁩ חדרים חדשים"), and a pull reads everything.
 * Loading, error, offline, empty (no gold: DEC-8), the filter emptied it (DEC-12), a search found nothing. A refusal
 * of "הצטרף" is a Toast with its reason's mark; the gate opens the not-eligible sheet; the email its own sheet with
 * "אמת עכשיו" (DEC-11); `inRoom` asks (9.7). The screen never talks to the network: the route gives it the store.
 */
export function RoomsTabScreen({
  loadMine,
  inMine,
  loadVisited,
  removeVisited,
  loadList,
  joinPublic,
  joinVisited,
  joinCode,
  appLanguage,
  offline,
  live,
  onEnterMine,
  onJoinWithCode,
  onJoined,
  onOpenPublic,
  onPlayRanked,
  onVerifyEmail,
  onTab,
  toast,
  settings = ROOMS_UI,
}: RoomsTabScreenProps) {
  const { t } = useTranslation('rooms');
  const { top } = useSafeAreaInsets();
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const deps = useRef({ loadMine, loadVisited, loadList });
  useEffect(() => {
    deps.current = { loadMine, loadVisited, loadList };
  });

  // -- my room and the visited block ---------------------------------------------------------------------
  const [mine, setMine] = useState<MyRoom | null | undefined>(undefined);
  const [visited, setVisited] = useState<VisitedState>({ kind: 'loading' });
  const readVisited = useCallback(() => {
    void deps.current.loadVisited().then((out) => {
      if (!alive.current) return;
      if (out.ok) setVisited({ kind: 'rooms', rooms: out.value });
      else setVisited((was) => (was.kind === 'rooms' ? was : { kind: 'error' }));
    });
  }, []);
  const readMine = useCallback(() => {
    void deps.current.loadMine().then((out) => {
      if (alive.current && out.ok) setMine(out.value);
    });
  }, []);

  // -- the list ------------------------------------------------------------------------------------------
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState(() => searchTermOf(''));
  const [list, setList] = useState<ListState>(EMPTY_LIST);
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  });
  /** A next page is being read (onEndReached may come again meanwhile). */
  const moreAsked = useRef(false);
  /** The latest fresh read or refresh: an older answer is dropped. */
  const asked = useRef(0);
  /**
   * The list the cursor belongs to: a fresh read and the pill's list start another, and a page asked for the one
   * before is dropped. A refresh keeps it (its cards stay in place, and the cursor with them).
   */
  const generation = useRef(0);
  const reported = useRef(false);

  const read = useCallback(
    (how: 'fresh' | 'refresh' | 'more', report?: 'list' | 'search') => {
      const now = listRef.current;
      if (how === 'more' && (now.nextCursor === null || moreAsked.current)) return;
      if (how === 'more') moreAsked.current = true;
      const page =
        how === 'more'
          ? { cursor: now.nextCursor ?? undefined }
          : how === 'refresh'
            ? { limit: refreshLimitOf(now.cards.length) }
            : {};
      const query = queryOf(filter, term, appLanguage, page);
      if (how === 'fresh') generation.current++;
      const id = how === 'more' ? null : ++asked.current;
      const gen = generation.current;
      // Only the answer sets the state (a read may start from an effect); a refusal of "more" frees it again. A
      // page has its own check (the list it continues), so a refresh meanwhile never leaves its skeleton up.
      void deps.current.loadList(query, report).then((out) => {
        if (how === 'more') moreAsked.current = false;
        if (!alive.current) return;
        if (how === 'more' ? gen !== generation.current : id !== asked.current) {
          if (how === 'more') setList((s) => (s.more ? { ...s, more: false } : s));
          return;
        }
        if (!out.ok) {
          setList((s) => ({
            ...s,
            loading: false,
            more: how === 'refresh' ? s.more : false,
            error: how === 'fresh' || s.error,
          }));
          return;
        }
        const r = out.value;
        setList((s) => {
          if (how === 'more')
            return { ...s, cards: appendPage(s.cards, r.rooms), nextCursor: r.nextCursor, more: false };
          if (how === 'refresh' && s.cards.length > 0) {
            const merged = mergeRefresh(s.cards, r.rooms, r.nextCursor === null);
            return {
              ...s,
              cards: merged.cards,
              newCount: merged.newCount,
              latest: merged.newCount > 0 ? r.rooms : null,
              latestCursor: merged.newCount > 0 ? r.nextCursor : null,
              total: r.total,
              error: false,
            };
          }
          return {
            cards: r.rooms,
            nextCursor: r.nextCursor,
            total: r.total,
            loading: false,
            error: false,
            latest: null,
            latestCursor: null,
            newCount: 0,
            more: false,
          };
        });
      });
    },
    [filter, term, appLanguage],
  );

  // What the field holds now draws at once ("מקלידים לפחות", the code's suggestion, the visited block folding
  // away); the list's query waits for the last key (ROOMS_UI.searchDebounceMs), but nothing or a code is at once.
  const typed = searchTermOf(search);
  const typedKey = JSON.stringify(typed);
  useEffect(() => {
    const next = JSON.parse(typedKey) as SearchTerm;
    const apply = () => setTerm((was) => (JSON.stringify(was) === typedKey ? was : next));
    if (next.kind === 'none' || next.kind === 'code') {
      apply();
      return;
    }
    const timer = setTimeout(apply, settings.searchDebounceMs);
    return () => clearTimeout(timer);
  }, [typedKey, settings.searchDebounceMs]);

  // A new filter or search: the list from the top.
  const searching = term.kind === 'name' || term.kind === 'code';
  const typing = typed.kind !== 'none';
  useEffect(() => {
    if (offline || term.kind === 'short') return;
    const report = searching ? 'search' : reported.current ? undefined : 'list';
    if (report === 'list') reported.current = true;
    read('fresh', report);
  }, [read, offline, term, searching]);

  // In front: my room and the visited block now, and everything again every listRefreshMs (DEC-36). Back in front
  // (another screen was over the tab, or the app was away): the list at once too, reported as an opening
  // (rooms_list); the first opening's list is the read above.
  const readNow = useRef(read);
  useEffect(() => {
    readNow.current = read;
  });
  const opened = useRef(false);
  useEffect(() => {
    if (!live || offline) return;
    readMine();
    readVisited();
    if (opened.current) readNow.current('refresh', 'list');
    opened.current = true;
    const timer = setInterval(() => {
      readVisited();
      readNow.current('refresh');
    }, settings.listRefreshMs);
    return () => clearInterval(timer);
  }, [live, offline, readMine, readVisited, settings.listRefreshMs]);

  const [pulling, setPulling] = useState(false);
  const pull = () => {
    setPulling(true);
    readMine();
    readVisited();
    read('fresh');
    setTimeout(() => {
      if (alive.current) setPulling(false);
    }, 0);
  };

  const flat = useRef<FlatList<Card>>(null);
  const showNew = () => {
    flat.current?.scrollToOffset({ offset: 0, animated: false });
    // The pill's list comes with its own next page: the old cursor followed cards it no longer shows.
    if (listRef.current.latest) generation.current++;
    setList((s) =>
      s.latest
        ? {
            ...s,
            cards: s.latest,
            nextCursor: s.latestCursor,
            latest: null,
            latestCursor: null,
            newCount: 0,
            more: false,
          }
        : s,
    );
  };

  // -- entering ------------------------------------------------------------------------------------------
  const [entering, setEntering] = useState(false);
  const [sheet, setSheet] = useState<Sheet_>(null);
  const [lastGate, setLastGate] = useState<GateSheet | null>(null);
  const [question, setQuestion] = useState<{ q: InRoomQuestion; retry: () => void } | null>(null);
  const [asking, setAsking] = useState(false);

  const enter = (entry: Entry, card: Card | null) => {
    if (entering) return;
    setEntering(true);
    void entry().then((out) => {
      if (!alive.current) return;
      setEntering(false);
      if (out.ok) return onJoined();
      refused(out.problem, card, entry);
    });
  };

  const refused = (problem: RoomsProblem, card: Card | null, entry: Entry) => {
    const what = joinRefusalOf(t, problem);
    if (what.kind === 'inRoom') {
      setQuestion({
        q: inRoomQuestionOf(t, problem, 'room'),
        retry: () => enter(() => entry({ leaveRoom: true }), card),
      });
      setAsking(true);
      return;
    }
    if (what.kind === 'gate')
      return setSheet({ kind: 'gate', card, refusal: what.refusal ?? card?.refusal ?? null });
    if (what.kind === 'email') return setSheet({ kind: 'email' });
    toast(what.message, what.icon);
    // The list changed under the tap (full, gone): read it again.
    if (problem.code === 'roomFull' || problem.code === 'notOpen') read('refresh');
  };

  const pickVisited = (room: VisitedRoom) => {
    // A gated row (D202): the not-eligible sheet, as its card in the list opens ([R12]), with the room's limits.
    if (room.state === 'gated')
      return setSheet({
        kind: 'gate',
        card: null,
        refusal: room.gate ?? null,
        title: visitedRowOf(t, room).title,
        ...(room.limits ? { limits: room.limits } : {}),
      });
    const why = visitedTapToast(t, room.state);
    if (why) return toast(why, room.state === 'full' ? 'users' : 'doorClosed');
    enter((opts) => joinVisited(room.roomId, opts), null);
  };

  const remove = (room: VisitedRoom) => {
    void removeVisited(room.roomId).then((out) => {
      if (!alive.current) return;
      if (out.ok) {
        setVisited((v) =>
          v.kind === 'rooms' ? { kind: 'rooms', rooms: v.rooms.filter((r) => r.roomId !== room.roomId) } : v,
        );
        toast(t('visited.removed'), 'trash');
      } else toast(t('visited.removeFailed'), 'alert');
    });
  };

  // -- drawing -------------------------------------------------------------------------------------------
  const kind = listKindOf({
    offline,
    loading: list.loading,
    error: list.error,
    cards: list.cards.length,
    filter,
    term,
  });
  const publicCheck = mine?.publicCheck;
  const openLocked = publicCheck?.missing === 'level';

  // "The filter emptied the list" says how many rooms there are without it (DEC-12): one small read.
  const [unfiltered, setUnfiltered] = useState<number | null>(null);
  const filterEmpty = kind === 'filterEmpty';
  useEffect(() => {
    if (!filterEmpty) return;
    let on = true;
    void deps.current
      .loadList(queryOf(NO_FILTER, searchTermOf(''), appLanguage, { limit: 1 }))
      .then((out) => {
        if (on && alive.current && out.ok) setUnfiltered(out.value.total);
      });
    return () => {
      on = false;
    };
  }, [filterEmpty, appLanguage]);

  const header = (
    <View style={styles.header}>
      <View style={styles.titles}>
        <Text style={styles.title} accessibilityRole="header">
          {t('tab.title')}
        </Text>
        <View style={styles.mineLine}>
          <Icon name="door" size={size.icon.inline} color={color.textMuted} />
          <Text style={styles.muted} numberOfLines={1} testID="rooms-tab-mine">
            {myRoomLineOf(t, myRoomLineInput(mine, inMine))}
          </Text>
        </View>
      </View>
      <View style={styles.pair}>
        <Button
          label={t('entry.enter')}
          size="modal"
          onPress={onEnterMine}
          disabled={offline}
          accessibilityHint={t('entry.enterHint')}
          style={styles.half}
          testID="rooms-tab-enter"
        />
        <Button
          label={t('entry.joinWithCode')}
          variant="secondary"
          skew
          size="modal"
          onPress={onJoinWithCode}
          disabled={offline}
          style={styles.half}
          testID="rooms-tab-join-code"
        />
      </View>

      {typing || offline ? null : (
        <VisitedRooms
          mode="tab"
          state={visited}
          onPick={pickVisited}
          onRemove={remove}
          onRetry={readVisited}
          disabled={entering}
          testID="rooms-tab-visited"
        />
      )}

      <Text style={styles.section} accessibilityRole="header">
        {t('tab.listTitle')}
      </Text>
      <View style={styles.search}>
        <Icon name="search" size={size.icon.inline} color={color.textMuted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t('tab.search')}
          placeholderTextColor={color.input.placeholder}
          accessibilityLabel={t('tab.searchLabel')}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          editable={!offline}
          style={styles.searchInput}
          testID="rooms-tab-search"
        />
        {search !== '' ? (
          <Pressable
            onPress={() => setSearch('')}
            hitSlop={space[4]}
            accessibilityRole="button"
            accessibilityLabel={t('tab.searchClear')}
            testID="rooms-tab-search-clear"
          >
            <Icon name="close" size={size.icon.inline} color={color.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {typed.kind === 'short' ? (
        <Text style={styles.muted} testID="rooms-tab-search-short">
          {t('tab.searchShort', { count: ROOM_RULES.searchMinChars })}
        </Text>
      ) : null}
      {typed.kind === 'code' ? (
        <Pressable
          onPress={() => enter((opts) => joinCode(typed.code, opts), null)}
          disabled={entering}
          accessibilityRole="button"
          style={({ pressed }) => [styles.suggest, pressed && styles.pressed]}
          testID="rooms-tab-code-suggest"
        >
          <Icon name="key" size={size.icon.row} color={color.accent} />
          <View style={styles.flex}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {t('tab.codeSuggest', { code: codeText(typed.code) })}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {t('tab.codeSuggestHint')}
            </Text>
          </View>
          <Icon name="chevronForward" size={size.icon.chevron} color={color.iconFaint} />
        </Pressable>
      ) : null}
      <View style={styles.chips} accessibilityRole="radiogroup" testID="rooms-tab-types">
        {TYPE_CHIPS.map((chip) => (
          <FilterChip
            key={chip}
            label={chip === 'all' ? t('tab.all') : gameTypeName(t, chip)}
            on={filter.type === chip}
            radio
            onPress={() => setFilter((f) => ({ ...f, type: chip as TypeChip }))}
            testID={`rooms-tab-type-${chip}`}
          />
        ))}
      </View>
      <View style={styles.chips}>
        <FilterChip
          label={t('tab.joinable')}
          on={filter.joinable}
          onPress={() => setFilter((f) => ({ ...f, joinable: !f.joinable }))}
          testID="rooms-tab-joinable"
        />
        <FilterChip
          label={t('tab.myLanguage')}
          on={filter.myLanguage}
          onPress={() => setFilter((f) => ({ ...f, myLanguage: !f.myLanguage }))}
          testID="rooms-tab-my-language"
        />
      </View>
    </View>
  );

  const empty =
    kind === 'loading' ? (
      <SkeletonGroup label={t('tab.loading')} testID="rooms-tab-loading">
        <View style={styles.cards}>
          {[0, 1].map((i) => (
            <SkeletonCard key={i} avatar={size.avatar.list.size} lines={3} style={styles.skeleton} />
          ))}
        </View>
      </SkeletonGroup>
    ) : kind === 'error' ? (
      <StateView
        icon="alert"
        tone="danger"
        title={t('tab.loadError')}
        actions={[
          {
            label: t('tab.retry'),
            onPress: () => {
              setList((s) => ({ ...s, loading: true, error: false }));
              read('fresh');
            },
            icon: 'refresh',
            variant: 'secondary',
            testID: 'rooms-tab-retry',
          },
        ]}
        testID="rooms-tab-error"
      />
    ) : kind === 'offline' ? (
      <StateView
        icon="wifiOff"
        title={t('tab.offlineTitle')}
        body={t('tab.offlineBody')}
        testID="rooms-tab-offline"
      />
    ) : kind === 'filterEmpty' ? (
      <View style={styles.emptyBox} testID="rooms-tab-filter-empty">
        <Text style={styles.rowTitle}>{t('tab.filterEmptyTitle')}</Text>
        <Text style={styles.muted}>
          {unfiltered === null ? '' : t('tab.filterEmptyBody', { count: unfiltered })}
        </Text>
        <Button
          label={t('tab.clearFilter')}
          variant="ghost"
          size="sm"
          onPress={() => setFilter(NO_FILTER)}
          testID="rooms-tab-clear-filter"
        />
      </View>
    ) : kind === 'searchEmpty' ? (
      <View style={styles.emptyBox} testID="rooms-tab-search-empty">
        <Text style={styles.rowTitle}>
          {t('tab.searchEmpty', {
            q: isolateName(term.kind === 'name' || term.kind === 'code' ? term.q : ''),
          })}
        </Text>
        <Text style={styles.muted}>{t('tab.searchNote')}</Text>
      </View>
    ) : kind === 'empty' ? (
      <View style={styles.emptyBox} testID="rooms-tab-empty">
        <Icon name="doorClosed" size={size.icon.header} color={color.textMuted} />
        <Text style={styles.rowTitle}>{t('tab.emptyTitle')}</Text>
        <Text style={[styles.muted, styles.center]}>{t('tab.emptyBody')}</Text>
        {/* No gold here: the screen's gold is "כנס לחדר" (DEC-8). Under the level: the locked one. */}
        <Button
          label={
            openLocked
              ? t('tab.openLocked', { level: ltr(String(publicCheck?.needLevel ?? ROOM_RULES.publicLevel)) })
              : t('tab.openMine')
          }
          variant="secondary"
          size="modal"
          icon={openLocked ? 'lock' : 'globe'}
          disabled={openLocked}
          onPress={onOpenPublic}
          testID="rooms-tab-open-public"
        />
        <Button
          label={t('tab.playRanked')}
          variant="ghost"
          size="sm"
          icon="trophy"
          onPress={onPlayRanked}
          testID="rooms-tab-play-ranked"
        />
      </View>
    ) : null;

  const footer =
    kind !== 'cards' ? null : list.nextCursor !== null ? (
      list.more ? (
        <SkeletonCard
          avatar={size.avatar.list.size}
          lines={3}
          style={styles.skeleton}
          testID="rooms-tab-more"
        />
      ) : null
    ) : (
      <Text style={[styles.muted, styles.center, styles.end]} testID="rooms-tab-end">
        {t('tab.end')}
      </Text>
    );

  const open = sheet?.kind === 'gate' ? sheet : null;
  // What the not-eligible sheet draws: the last one opened, kept while it leaves the screen, so its title and gap
  // never jump to the bare sheet's during the exit (set while rendering: React's "state from the last render").
  if (open !== null && open !== lastGate) setLastGate(open);
  const gateSheet = open ?? lastGate;
  const gap = gateSheet?.refusal ? gateGapOf(t, gateSheet.refusal) : null;

  return (
    <View style={[styles.root, { paddingTop: top }]} testID="rooms-tab">
      <View style={styles.flex}>
        <FlatList
          ref={flat}
          data={kind === 'cards' ? list.cards : []}
          keyExtractor={(c) => c.roomId}
          renderItem={({ item }) => (
            <View style={styles.cardWrap}>
              <PublicRoomCard
                model={cardModelOf(t, item)}
                avatarId={item.owner.avatarId}
                country={item.owner.country}
                onJoin={() => enter((opts) => joinPublic(item.roomId, opts), item)}
                onLocked={() =>
                  item.state === 'full'
                    ? toast(t('visited.fullToast'), 'users')
                    : setSheet({ kind: 'gate', card: item, refusal: item.refusal ?? null })
                }
                disabled={entering}
              />
            </View>
          )}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={footer}
          onEndReached={() => {
            if (list.nextCursor !== null) setList((s) => ({ ...s, more: true }));
            read('more');
          }}
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl refreshing={pulling} onRefresh={pull} tintColor={color.textMuted} />
          }
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
          testID="rooms-tab-list"
        />
        {list.newCount > 0 && kind === 'cards' ? (
          <Pressable
            onPress={showNew}
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            style={styles.newPill}
            testID="rooms-tab-new"
          >
            <Icon name="arrowUp" size={size.icon.inline} color={color.text} />
            <Text style={styles.newText}>{t('tab.newRooms', { count: list.newCount })}</Text>
          </Pressable>
        ) : null}
      </View>
      <BottomNav active="rooms" onSelect={onTab} testID="nav" />

      <Sheet
        visible={open !== null}
        onClose={() => setSheet(null)}
        title={
          gateSheet?.title ??
          (gateSheet?.card ? cardModelOf(t, gateSheet.card).title : t('tab.notEligible.title'))
        }
        subtitle={t('tab.notEligible.subtitle')}
        testID="rooms-tab-not-eligible"
      >
        <View style={styles.sheetBody}>
          {gap ? (
            <View style={styles.gapRow} testID="rooms-tab-not-eligible-gap">
              <Icon name="lock" size={size.icon.row} color={color.warning} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{gap.need}</Text>
                <Text style={styles.muted}>{gap.mine}</Text>
              </View>
            </View>
          ) : null}
          {(gateSheet?.card?.gate ?? gateSheet?.limits ?? [])
            .filter((l) => l.gameType !== gateSheet?.refusal?.gameType)
            .map((l) => (
              <View key={l.gameType} style={styles.gapRow}>
                <Icon name="shield" size={size.icon.row} color={color.textMuted} />
                <Text style={[styles.muted, styles.flex]}>{gateLimitText(t, l)}</Text>
              </View>
            ))}
          <Text style={styles.muted}>{t('tab.notEligible.note')}</Text>
          <View style={styles.pair}>
            <Button
              label={t('tab.notEligible.ok')}
              size="modal"
              onPress={() => setSheet(null)}
              style={styles.half}
              testID="rooms-tab-not-eligible-ok"
            />
            <Button
              label={t('entry.joinWithCode')}
              variant="secondary"
              skew
              size="modal"
              onPress={() => {
                setSheet(null);
                onJoinWithCode();
              }}
              style={styles.half}
              testID="rooms-tab-not-eligible-code"
            />
          </View>
        </View>
      </Sheet>

      <Sheet
        visible={sheet?.kind === 'email'}
        onClose={() => setSheet(null)}
        title={t('tab.email.title')}
        testID="rooms-tab-email"
      >
        <View style={styles.sheetBody}>
          <Text style={styles.muted}>{t('errors.emailNotVerified')}</Text>
          <Button
            label={t('tab.email.verify')}
            size="modal"
            icon="mail"
            onPress={() => {
              setSheet(null);
              onVerifyEmail();
            }}
            testID="rooms-tab-email-verify"
          />
        </View>
      </Sheet>

      <InRoomDialog
        question={question?.q ?? null}
        visible={asking}
        onLeave={() => {
          setAsking(false);
          const q = question;
          if (q && !q.q.notice) q.retry();
        }}
        onStay={() => setAsking(false)}
      />
    </View>
  );
}

/** A chip of the filter: a radio (the game type) or a toggle, with a check mark when on (never colour alone). */
function FilterChip({
  label,
  on,
  radio = false,
  onPress,
  testID,
}: {
  label: string;
  on: boolean;
  radio?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={radio ? 'radio' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
      testID={testID}
    >
      {on ? <Icon name="check" size={size.icon.inline} color={color.accent} /> : null}
      <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: tokens.layout.gutterGame, paddingBottom: space[12] },
  header: { gap: space[6], paddingBottom: space[6] },
  titles: { gap: space[1], paddingTop: space[6] },
  title: { ...text('screenTitle'), color: color.text },
  mineLine: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  muted: { ...text('caption'), color: color.textMuted },
  center: { textAlign: 'center' },
  end: { paddingVertical: space[8] },
  pair: { flexDirection: 'row', gap: space[4] },
  half: { flex: 1 },
  section: { ...text('label'), color: color.textMuted },
  search: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    paddingHorizontal: space[6],
    borderRadius: radius.button,
    borderWidth: tokens.border.hairline,
    borderColor: color.input.border,
    backgroundColor: color.input.bg,
  },
  searchInput: { ...text('body'), flex: 1, color: color.input.text, paddingVertical: space[3] },
  suggest: {
    minHeight: size.listRow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[5],
    paddingHorizontal: space[6],
    borderRadius: radius.card,
    borderWidth: tokens.border.hairline,
    borderColor: color.accent,
  },
  pressed: { backgroundColor: color.pressedOverlay },
  rowTitle: { ...text('rowTitle'), color: color.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  chip: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[6],
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
  },
  chipOn: { borderColor: color.accent, backgroundColor: color.accentSubtle },
  chipText: { ...text('label'), color: color.textMuted },
  chipTextOn: { color: color.text },
  cards: { gap: space[6] },
  cardWrap: { paddingBottom: space[6] },
  skeleton: { minHeight: ROOMS_UI.cardHeight },
  emptyBox: { alignItems: 'center', gap: space[5], paddingVertical: space[10] },
  newPill: {
    position: 'absolute',
    top: space[4],
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: size.touch,
    paddingHorizontal: space[7],
    borderRadius: radius.pill,
    backgroundColor: color.surface2,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
  },
  newText: { ...text('label'), color: color.text },
  sheetBody: { gap: space[6] },
  gapRow: { flexDirection: 'row', alignItems: 'center', gap: space[5] },
});
