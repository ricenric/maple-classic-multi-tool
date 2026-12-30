import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  GripVertical,
  LayoutGrid,
  List,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  RESET_TYPES,
  WEEKDAYS,
  type ChecklistTask,
  type ResetConfig,
  type ResetType,
  type Subtask,
} from '../types';
import {
  createId,
  formatCountdown,
  formatLocalResetTime,
  formatResetLabel,
  getCustomScheduleBadge,
  getEffectiveTaskCount,
  getMsUntilNextReset,
  getResetWindow,
  isResetUrgent,
  isSubtaskCompleted,
  isTaskCompleted,
} from '../lib/resets';

type GroupMode = 'reset' | 'category' | 'flat';
type DoneMode = 'keep' | 'sink' | 'hide';

interface ChecklistViewProps {
  tasks: ChecklistTask[];
  now: Date;
  resetHourUtc: number;
  onToggleComplete: (task: ChecklistTask) => void;
  onUpdateCount: (task: ChecklistTask, delta: number) => void;
  onToggleSubtask: (task: ChecklistTask, subtaskId: string) => void;
  onAddSubtask: (task: ChecklistTask, title: string) => void;
  onDeleteSubtask: (task: ChecklistTask, subtaskId: string) => void;
  onTogglePin: (taskId: string) => void;
  onSaveTask: (draft: {
    id?: string;
    title: string;
    subtext: string;
    category: string;
    resetType: ResetType;
    resetConfig: ResetConfig;
    pinned?: boolean;
    targetCount?: number;
    subtasks?: Subtask[];
  }) => void;
  onDeleteTask: (taskId: string) => void;
  onArchiveTask: (taskId: string, archived: boolean) => void;
  onMoveTask: (
    draggedId: string,
    targetId: string | null,
    position: 'before' | 'after' | 'end',
    patch?: { resetType?: ResetType; category?: string }
  ) => void;
  onReorderTask: (taskId: string, direction: 'up' | 'down') => void;
  onResetFiltered: (taskIds: string[], label?: string) => void;
  onImportStarters: () => void;
}

interface TaskFormState {
  id?: string;
  title: string;
  subtext: string;
  category: string;
  resetType: ResetType;
  dayOfWeek: number;
  dayOfMonth: number;
  intervalHours: number;
  targetCount: number;
  pinned: boolean;
  subtasks: Subtask[];
  newSubtaskTitle: string;
}

interface SectionDescriptor {
  key: string;
  title: string;
  accent: string;
  resetType?: ResetType;
  category?: string;
  countdown?: string;
  urgent?: boolean;
  tasks: ChecklistTask[];
}

const EMPTY_FORM: TaskFormState = {
  title: '',
  subtext: '',
  category: 'Dailies',
  resetType: 'daily',
  dayOfWeek: 0,
  dayOfMonth: 1,
  intervalHours: 24,
  targetCount: 1,
  pinned: false,
  subtasks: [],
  newSubtaskTitle: '',
};

const RESET_ACCENT: Record<ResetType, string> = {
  daily: '#f97316',
  weekly: '#eab308',
  biweekly: '#14b8a6',
  monthly: '#38bdf8',
  interval: '#a78bfa',
  once: '#94a3b8',
};

const RESET_ORDER: ResetType[] = ['daily', 'weekly', 'biweekly', 'monthly', 'interval', 'once'];
const VIEW_PREFS_KEY = 'maple_checklist_view_prefs_v1';

/** Prefer pointerWithin so 2-column cross-section drags track the cursor accurately; fall back to closestCenter. */
const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) {
    // Prefer individual task items over the surrounding section container when hovering directly on a task
    const taskHits = pointerCollisions.filter((c) => !String(c.id).startsWith('section::'));
    return taskHits.length > 0 ? taskHits : pointerCollisions;
  }
  return closestCenter(args);
};

/** Renders plain text with clickable https:// / http:// links */
function renderLinkifiedText(text: string): ReactNode {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) => {
    if (part.startsWith('http://') || part.startsWith('https://')) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="underline hover:opacity-80"
          style={{ color: 'var(--accent-maple)' }}
        >
          {part.replace(/^https?:\/\/(www\.)?/, '')}
        </a>
      );
    }
    return part;
  });
}

function loadViewPrefs(): { groupMode: GroupMode; doneMode: DoneMode; collapsed: string[] } {
  try {
    const raw = localStorage.getItem(VIEW_PREFS_KEY);
    if (!raw) return { groupMode: 'reset', doneMode: 'sink', collapsed: [] };
    const parsed = JSON.parse(raw) as Partial<{
      groupMode: GroupMode;
      doneMode: DoneMode;
      collapsed: string[];
    }>;
    return {
      groupMode:
        parsed.groupMode === 'category' || parsed.groupMode === 'flat' ? parsed.groupMode : 'reset',
      doneMode:
        parsed.doneMode === 'keep' || parsed.doneMode === 'hide' ? parsed.doneMode : 'sink',
      collapsed: Array.isArray(parsed.collapsed) ? parsed.collapsed : [],
    };
  } catch {
    return { groupMode: 'reset', doneMode: 'sink', collapsed: [] };
  }
}

interface DroppableSectionWrapperProps {
  sectionKey: string;
  accent: string;
  isHighlighted: boolean;
  children: ReactNode;
}

function DroppableSectionWrapper({
  sectionKey,
  accent,
  isHighlighted,
  children,
}: DroppableSectionWrapperProps) {
  const { setNodeRef } = useDroppable({
    id: `section::${sectionKey}`,
  });

  return (
    <section
      ref={setNodeRef}
      className={`surface-card rounded-2xl overflow-hidden transition-all ${
        isHighlighted ? 'section-drop-active' : ''
      }`}
      style={{ borderLeft: `4px solid ${accent}` }}
    >
      {children}
    </section>
  );
}

interface SortableTaskRowProps {
  task: ChecklistTask;
  idx: number;
  totalInSection: number;
  sectionKey: string;
  now: Date;
  resetHourUtc: number;
  groupMode: GroupMode;
  showArchived: boolean;
  organizeMode: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onToggleComplete: () => void;
  onUpdateCount: (delta: number) => void;
  onToggleSubtask: (subtaskId: string) => void;
  onAddSubtask: (title: string) => void;
  onDeleteSubtask: (subtaskId: string) => void;
  onTogglePin: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onReorder: (direction: 'up' | 'down') => void;
}

function SortableTaskRow({
  task,
  idx,
  totalInSection,
  sectionKey,
  now,
  resetHourUtc,
  groupMode,
  showArchived,
  organizeMode,
  isExpanded,
  onToggleExpand,
  onToggleComplete,
  onUpdateCount,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onTogglePin,
  onEdit,
  onArchive,
  onDelete,
  onReorder,
}: SortableTaskRowProps) {
  const [newSubTitle, setNewSubTitle] = useState('');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: showArchived,
    data: { sectionKey },
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    backgroundColor: 'var(--bg-input)',
    border: `1px solid ${
      task.pinned && !isTaskCompleted(task, now, resetHourUtc)
        ? 'rgba(250, 204, 21, 0.35)'
        : 'var(--border-subtle)'
    }`,
    opacity: isDragging ? 0.25 : 1,
  };

  const done = isTaskCompleted(task, now, resetHourUtc);
  const isCounter = (task.targetCount || 1) > 1 && task.subtasks.length === 0;
  const currentCount = getEffectiveTaskCount(task, now, resetHourUtc);
  const nextMs = getMsUntilNextReset(task, now, resetHourUtc);
  const customScheduleBadge = groupMode === 'reset' ? getCustomScheduleBadge(task) : null;
  const hasSubtasks = task.subtasks.length > 0;
  const completedSubtasks = task.subtasks.filter((s) =>
    isSubtaskCompleted(s, task, now, resetHourUtc)
  ).length;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`task-card group rounded-xl px-2.5 py-2 transition-shadow ${
        done ? 'is-complete' : ''
      }`}
    >
      <div className="flex items-center gap-2">
        {/* Touch-friendly drag handle */}
        {!showArchived && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag ${task.title}`}
            title="Drag to reorder or move between sections"
            className={`shrink-0 p-0.5 rounded touch-none cursor-grab active:cursor-grabbing transition-opacity ${
              organizeMode ? 'opacity-80' : 'opacity-30 group-hover:opacity-80'
            }`}
            style={{ color: 'var(--text-muted)' }}
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}

        {/* Checkbox */}
        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={done ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
          className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-all cursor-pointer"
          style={{
            backgroundColor: done ? 'var(--accent-leaf)' : 'transparent',
            border: `2px solid ${done ? 'var(--accent-leaf)' : 'var(--border-strong)'}`,
            color: '#ffffff',
          }}
        >
          {done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        </button>

        {/* Title & Meta */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {task.pinned && (
              <Star
                className="w-3.5 h-3.5 shrink-0 fill-current"
                style={{ color: 'var(--accent-gold)' }}
              />
            )}
            <span
              className={`text-sm font-semibold leading-snug ${
                done ? 'line-through opacity-65' : ''
              }`}
            >
              {task.title}
            </span>

            {/* Custom weekday / day-of-month badge in By Reset view */}
            {customScheduleBadge && (
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--accent-gold-soft)',
                  color: 'var(--accent-gold)',
                }}
                title={`Resets on ${customScheduleBadge} (${String(resetHourUtc).padStart(2, '0')}:00 UTC)`}
              >
                {customScheduleBadge}
              </span>
            )}

            {/* Category tag in By Reset view */}
            {groupMode === 'reset' && task.category && (
              <span
                className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--bg-surface-alt)',
                  color: 'var(--text-muted)',
                }}
              >
                {task.category}
              </span>
            )}

            {/* Reset badge in Category/Flat views */}
            {groupMode !== 'reset' && (
              <span
                className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--accent-maple-soft)',
                  color: RESET_ACCENT[task.resetType],
                }}
              >
                {formatResetLabel(task)}
              </span>
            )}

            {/* Per-row timer only for custom cooldowns */}
            {task.resetType === 'interval' && (
              <span
                className="text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--bg-surface-alt)',
                  color: done && nextMs ? 'var(--accent-maple)' : 'var(--accent-leaf)',
                }}
              >
                {done && nextMs ? `Ready in ${formatCountdown(nextMs)}` : 'Ready'}
              </span>
            )}

            {/* Sub-task expand pill */}
            {hasSubtasks && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="inline-flex items-center gap-1 text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor:
                    completedSubtasks === task.subtasks.length
                      ? 'var(--accent-leaf-soft)'
                      : 'var(--bg-surface-alt)',
                  color:
                    completedSubtasks === task.subtasks.length
                      ? 'var(--accent-leaf)'
                      : 'var(--text-secondary)',
                }}
                title={isExpanded ? 'Hide sub-tasks' : 'Show sub-tasks'}
              >
                <ListChecks className="w-3 h-3" />
                {completedSubtasks}/{task.subtasks.length}
                {isExpanded ? (
                  <ChevronDown className="w-2.5 h-2.5" />
                ) : (
                  <ChevronRight className="w-2.5 h-2.5" />
                )}
              </button>
            )}
          </div>
          {task.subtext && (
            <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {renderLinkifiedText(task.subtext)}
            </p>
          )}
        </div>

        {/* Optional Repeatable Counter Pill */}
        {isCounter && !showArchived && (
          <div className="inline-flex items-center gap-0.5 rounded-lg px-1 py-0.5 shrink-0 surface-subtle">
            <button
              type="button"
              onClick={() => onUpdateCount(-1)}
              disabled={currentCount <= 0}
              aria-label={`Decrease progress for ${task.title}`}
              className="w-5 h-5 rounded text-xs font-bold disabled:opacity-30 cursor-pointer hover:opacity-75"
            >
              −
            </button>
            <span
              className="min-w-[2.4rem] text-center text-[11px] font-bold tabular-nums"
              style={{
                color: done ? 'var(--accent-leaf)' : 'var(--text-primary)',
              }}
            >
              {currentCount}/{task.targetCount}
            </span>
            <button
              type="button"
              onClick={() => onUpdateCount(1)}
              disabled={currentCount >= task.targetCount}
              aria-label={`Increase progress for ${task.title}`}
              className="w-5 h-5 rounded text-xs font-bold disabled:opacity-30 cursor-pointer hover:opacity-75"
            >
              +
            </button>
          </div>
        )}

        {/* Row Actions (hidden until hover/focus or Organize Mode) */}
        <div
          className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
            organizeMode
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }`}
        >
          {organizeMode && !showArchived && (
            <>
              <button
                type="button"
                onClick={() => onReorder('up')}
                disabled={idx === 0}
                aria-label="Move task up"
                className="p-1 rounded-lg disabled:opacity-25 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onReorder('down')}
                disabled={idx === totalInSection - 1}
                aria-label="Move task down"
                className="p-1 rounded-lg disabled:opacity-25 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {!showArchived && !hasSubtasks && (
            <button
              type="button"
              onClick={onToggleExpand}
              aria-label={`Add sub-tasks to ${task.title}`}
              title="Add sub-tasks"
              className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <ListChecks className="w-3.5 h-3.5" />
            </button>
          )}
          {!showArchived && (
            <button
              type="button"
              onClick={onTogglePin}
              aria-label={task.pinned ? `Unpin ${task.title}` : `Pin ${task.title}`}
              title={task.pinned ? 'Unpin' : 'Pin to top'}
              className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
              style={{
                color: task.pinned ? 'var(--accent-gold)' : 'var(--text-muted)',
              }}
            >
              <Star className={`w-3.5 h-3.5 ${task.pinned ? 'fill-current' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${task.title}`}
            title="Edit details"
            className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onArchive}
            aria-label={task.archived ? `Restore ${task.title}` : `Archive ${task.title}`}
            title={task.archived ? 'Restore' : 'Archive'}
            className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            {task.archived ? (
              <ArchiveRestore className="w-3.5 h-3.5" />
            ) : (
              <Archive className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${task.title}`}
            title="Delete (can undo)"
            className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--accent-danger)' }}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expandable Sub-tasks Drawer */}
      {isExpanded && !showArchived && (
        <div
          className="mt-2 ml-8 pl-3 space-y-1.5"
          style={{ borderLeft: '2px solid var(--border-subtle)' }}
        >
          {task.subtasks.map((sub) => {
            const subDone = isSubtaskCompleted(sub, task, now, resetHourUtc);
            return (
              <div key={sub.id} className="flex items-center gap-2 group/sub">
                <button
                  type="button"
                  onClick={() => onToggleSubtask(sub.id)}
                  aria-label={subDone ? `Uncheck ${sub.title}` : `Check ${sub.title}`}
                  className="w-4.5 h-4.5 rounded flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: subDone ? 'var(--accent-leaf)' : 'transparent',
                    border: `1.5px solid ${subDone ? 'var(--accent-leaf)' : 'var(--border-strong)'}`,
                    color: '#ffffff',
                  }}
                >
                  {subDone && <Check className="w-3 h-3 stroke-[3]" />}
                </button>
                <span
                  className={`flex-1 text-xs ${subDone ? 'line-through opacity-60' : ''}`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {sub.title}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteSubtask(sub.id)}
                  aria-label={`Delete sub-task ${sub.title}`}
                  className="p-0.5 rounded opacity-0 group-hover/sub:opacity-80 focus:opacity-100 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSubTitle.trim()) return;
              onAddSubtask(newSubTitle.trim());
              setNewSubTitle('');
            }}
            className="flex items-center gap-1.5 pt-0.5"
          >
            <input
              type="text"
              value={newSubTitle}
              onChange={(e) => setNewSubTitle(e.target.value)}
              placeholder="+ Add sub-task... (Enter)"
              className="flex-1 bg-transparent rounded px-2 py-1 text-xs focus:outline-none"
              style={{
                border: '1px dashed var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {newSubTitle.trim() && (
              <button
                type="submit"
                className="px-2 py-1 rounded text-[11px] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent-maple)' }}
              >
                Add
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  );
}

export function ChecklistView({
  tasks,
  now,
  resetHourUtc,
  onToggleComplete,
  onUpdateCount,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onTogglePin,
  onSaveTask,
  onDeleteTask,
  onArchiveTask,
  onMoveTask,
  onReorderTask,
  onResetFiltered,
  onImportStarters,
}: ChecklistViewProps) {
  const initialPrefs = useMemo(() => loadViewPrefs(), []);
  const [groupMode, setGroupMode] = useState<GroupMode>(initialPrefs.groupMode);
  const [doneMode, setDoneMode] = useState<DoneMode>(initialPrefs.doneMode);
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(
    () => new Set(initialPrefs.collapsed)
  );
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(() => new Set());
  const [organizeMode, setOrganizeMode] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [quickDrafts, setQuickDrafts] = useState<Record<string, string>>({});

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TaskFormState>(EMPTY_FORM);

  // dnd-kit drag state
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [overSectionKey, setOverSectionKey] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        VIEW_PREFS_KEY,
        JSON.stringify({
          groupMode,
          doneMode,
          collapsed: Array.from(collapsedKeys),
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [groupMode, doneMode, collapsedKeys]);

  const activeTasks = useMemo(() => tasks.filter((t) => !t.archived), [tasks]);
  const archivedCount = useMemo(() => tasks.filter((t) => t.archived).length, [tasks]);
  const activeDragTask = useMemo(
    () => (activeDragId ? tasks.find((t) => t.id === activeDragId) ?? null : null),
    [activeDragId, tasks]
  );

  const stats = useMemo(() => {
    const daily = activeTasks.filter((t) => t.resetType === 'daily');
    const weekly = activeTasks.filter((t) => t.resetType === 'weekly');
    const dailyDone = daily.filter((t) => isTaskCompleted(t, now, resetHourUtc)).length;
    const weeklyDone = weekly.filter((t) => isTaskCompleted(t, now, resetHourUtc)).length;
    const totalDone = activeTasks.filter((t) => isTaskCompleted(t, now, resetHourUtc)).length;

    const dailyNext = getResetWindow('daily', {}, now, resetHourUtc).nextBoundaryMs;
    const weeklyNext = getResetWindow('weekly', { dayOfWeek: 0 }, now, resetHourUtc).nextBoundaryMs;
    const monthlyNext = getResetWindow('monthly', { dayOfMonth: 1 }, now, resetHourUtc).nextBoundaryMs;

    const dailyMs = dailyNext !== null ? dailyNext - now.getTime() : null;
    const weeklyMs = weeklyNext !== null ? weeklyNext - now.getTime() : null;
    const monthlyMs = monthlyNext !== null ? monthlyNext - now.getTime() : null;

    return {
      dailyDone,
      dailyTotal: daily.length,
      weeklyDone,
      weeklyTotal: weekly.length,
      totalDone,
      total: activeTasks.length,
      dailyCountdown: formatCountdown(dailyMs),
      weeklyCountdown: formatCountdown(weeklyMs),
      monthlyCountdown: formatCountdown(monthlyMs),
      dailyUrgent: isResetUrgent('daily', dailyMs),
      weeklyUrgent: isResetUrgent('weekly', weeklyMs),
      monthlyUrgent: isResetUrgent('monthly', monthlyMs),
    };
  }, [activeTasks, now, resetHourUtc]);

  const visibleTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => t.archived === showArchived)
      .filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          t.subtext.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.subtasks.some((s) => s.title.toLowerCase().includes(q))
      );
  }, [tasks, showArchived, search]);

  const sortSectionTasks = (list: ChecklistTask[]): ChecklistTask[] => {
    const filtered =
      !showArchived && doneMode === 'hide'
        ? list.filter((t) => !isTaskCompleted(t, now, resetHourUtc))
        : list;

    return [...filtered].sort((a, b) => {
      if (!showArchived && doneMode === 'sink') {
        const aDone = isTaskCompleted(a, now, resetHourUtc);
        const bDone = isTaskCompleted(b, now, resetHourUtc);
        if (aDone !== bDone) return aDone ? 1 : -1;
      }
      if (!organizeMode && a.pinned !== b.pinned) {
        return a.pinned ? -1 : 1;
      }
      return a.sortOrder - b.sortOrder;
    });
  };

  const sections = useMemo<SectionDescriptor[]>(() => {
    if (showArchived) {
      return [
        {
          key: 'archived',
          title: 'Archived Tasks',
          accent: '#64748b',
          tasks: visibleTasks,
        },
      ];
    }

    if (groupMode === 'flat') {
      return [
        {
          key: 'all',
          title: 'All Tasks',
          accent: 'var(--accent-maple)',
          tasks: visibleTasks,
        },
      ];
    }

    if (groupMode === 'category') {
      const map = new Map<string, ChecklistTask[]>();
      for (const task of visibleTasks) {
        const cat = task.category || 'General';
        const list = map.get(cat) ?? [];
        list.push(task);
        map.set(cat, list);
      }
      const palette = ['#f97316', '#eab308', '#14b8a6', '#38bdf8', '#a78bfa', '#f43f5e'];
      return Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([cat, list], idx) => ({
          key: `cat:${cat}`,
          title: cat,
          accent: palette[idx % palette.length],
          category: cat,
          tasks: list,
        }));
    }

    const labelMap: Record<ResetType, string> = {
      daily: 'Daily Tasks',
      weekly: 'Weekly Tasks',
      biweekly: 'Bi-weekly Tasks',
      monthly: 'Monthly Tasks',
      interval: 'Custom Cooldowns',
      once: 'One-off Goals',
    };

    const list: SectionDescriptor[] = [];
    for (const rt of RESET_ORDER) {
      const allInGroup = visibleTasks.filter((t) => t.resetType === rt);
      const keepVisible =
        rt === 'daily' ||
        rt === 'weekly' ||
        allInGroup.length > 0 ||
        (activeDragId !== null && !showArchived);
      if (!keepVisible) continue;

      let countdown: string | undefined;
      let urgent = false;
      if (rt === 'daily') {
        countdown = stats.dailyCountdown;
        urgent = stats.dailyUrgent;
      } else if (rt === 'weekly') {
        countdown = stats.weeklyCountdown;
        urgent = stats.weeklyUrgent;
      } else if (rt === 'monthly') {
        countdown = stats.monthlyCountdown;
        urgent = stats.monthlyUrgent;
      } else if (rt === 'biweekly') {
        const next = getResetWindow('biweekly', {}, now, resetHourUtc).nextBoundaryMs;
        const ms = next !== null ? next - now.getTime() : null;
        countdown = formatCountdown(ms);
        urgent = isResetUrgent('biweekly', ms);
      }

      list.push({
        key: `reset:${rt}`,
        title: labelMap[rt],
        accent: RESET_ACCENT[rt],
        resetType: rt,
        countdown,
        urgent,
        tasks: allInGroup,
      });
    }
    return list;
  }, [showArchived, groupMode, visibleTasks, activeDragId, stats, now, resetHourUtc]);

  const toggleCollapse = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleExpandTask = (taskId: string) => {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const openCreateModal = (defaults?: { resetType?: ResetType; category?: string }) => {
    setForm({
      ...EMPTY_FORM,
      resetType: defaults?.resetType ?? 'daily',
      category:
        defaults?.category ??
        (defaults?.resetType === 'weekly'
          ? 'Weeklies'
          : defaults?.resetType === 'monthly'
            ? 'Economy'
            : 'Dailies'),
    });
    setModalOpen(true);
  };

  const openEditModal = (task: ChecklistTask) => {
    setForm({
      id: task.id,
      title: task.title,
      subtext: task.subtext,
      category: task.category || 'General',
      resetType: task.resetType,
      dayOfWeek: task.resetConfig.dayOfWeek ?? 0,
      dayOfMonth: task.resetConfig.dayOfMonth ?? 1,
      intervalHours: task.resetConfig.intervalHours ?? 24,
      targetCount: Math.max(1, task.targetCount || 1),
      pinned: task.pinned,
      subtasks: [...task.subtasks],
      newSubtaskTitle: '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;

    const resetConfig: ResetConfig = {};
    if (form.resetType === 'weekly' || form.resetType === 'biweekly') {
      resetConfig.dayOfWeek = form.dayOfWeek;
    } else if (form.resetType === 'monthly') {
      resetConfig.dayOfMonth = Math.max(1, Math.min(28, form.dayOfMonth || 1));
    } else if (form.resetType === 'interval') {
      resetConfig.intervalHours = Math.max(1, Math.round(form.intervalHours || 24));
    }

    const finalSubtasks = form.newSubtaskTitle.trim()
      ? [
          ...form.subtasks,
          { id: createId(), title: form.newSubtaskTitle.trim(), completedAt: null },
        ]
      : form.subtasks;

    onSaveTask({
      id: form.id,
      title: form.title.trim(),
      subtext: form.subtext.trim(),
      category: form.category.trim() || 'General',
      resetType: form.resetType,
      resetConfig,
      pinned: form.pinned,
      targetCount: Math.max(1, Math.floor(form.targetCount || 1)),
      subtasks: finalSubtasks,
    });
    setModalOpen(false);
  };

  const handleQuickAdd = (section: SectionDescriptor) => {
    const title = (quickDrafts[section.key] || '').trim();
    if (!title) return;

    const resetType: ResetType = section.resetType ?? 'daily';
    const resetConfig: ResetConfig =
      resetType === 'weekly' || resetType === 'biweekly'
        ? { dayOfWeek: 0 }
        : resetType === 'monthly'
          ? { dayOfMonth: 1 }
          : resetType === 'interval'
            ? { intervalHours: 24 }
            : {};

    onSaveTask({
      title,
      subtext: '',
      category:
        section.category ??
        (resetType === 'weekly'
          ? 'Weeklies'
          : resetType === 'monthly'
            ? 'Economy'
            : 'Dailies'),
      resetType,
      resetConfig,
      targetCount: 1,
      pinned: false,
      subtasks: [],
    });
    setQuickDrafts((prev) => ({ ...prev, [section.key]: '' }));
  };

  // ---------- dnd-kit Handlers ----------

  const findSectionForOverId = (overId: string): SectionDescriptor | undefined => {
    if (overId.startsWith('section::')) {
      const key = overId.slice('section::'.length);
      return sections.find((s) => s.key === key);
    }
    return sections.find((s) => s.tasks.some((t) => t.id === overId));
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragOver = (event: DragOverEvent) => {
    const overId = event.over ? String(event.over.id) : null;
    if (!overId) {
      setOverSectionKey(null);
      return;
    }
    const targetSection = findSectionForOverId(overId);
    setOverSectionKey(targetSection?.key ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const draggedId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : null;
    setActiveDragId(null);
    setOverSectionKey(null);

    if (!overId || draggedId === overId) return;

    const targetSection = findSectionForOverId(overId);
    if (!targetSection) return;

    const patch =
      groupMode === 'reset' && targetSection.resetType
        ? { resetType: targetSection.resetType }
        : groupMode === 'category' && targetSection.category
          ? { category: targetSection.category }
          : undefined;

    if (overId.startsWith('section::')) {
      onMoveTask(draggedId, null, 'end', patch);
      return;
    }

    const displayList = sortSectionTasks(targetSection.tasks);
    const fromIdx = displayList.findIndex((t) => t.id === draggedId);
    const toIdx = displayList.findIndex((t) => t.id === overId);
    const position: 'before' | 'after' =
      fromIdx !== -1 && toIdx !== -1 && fromIdx < toIdx ? 'after' : 'before';

    onMoveTask(draggedId, overId, position, patch);
  };

  const overallPct = stats.total > 0 ? Math.round((stats.totalDone / stats.total) * 100) : 0;

  const renderSectionCard = (section: SectionDescriptor) => {
    const rawTasks = section.tasks;
    const displayTasks = sortSectionTasks(rawTasks);
    const doneCount = rawTasks.filter((t) => isTaskCompleted(t, now, resetHourUtc)).length;
    const totalCount = rawTasks.length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    const isCollapsed = collapsedKeys.has(section.key);
    const isSectionDrop = overSectionKey === section.key && activeDragId !== null;
    const hiddenDoneCount = !showArchived && doneMode === 'hide' ? doneCount : 0;

    return (
      <DroppableSectionWrapper
        key={section.key}
        sectionKey={section.key}
        accent={section.accent}
        isHighlighted={isSectionDrop}
      >
        {/* Section Header */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-surface-alt)',
            borderBottom: isCollapsed ? 'none' : '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => toggleCollapse(section.key)}
            className="flex items-center gap-2 min-w-0 cursor-pointer text-left"
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            )}
            <h3 className="font-display font-semibold text-sm sm:text-base truncate">
              {section.title}
            </h3>
            <span
              className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full shrink-0"
              style={{
                backgroundColor:
                  totalCount > 0 && doneCount === totalCount
                    ? 'var(--accent-leaf-soft)'
                    : 'var(--bg-surface)',
                color:
                  totalCount > 0 && doneCount === totalCount
                    ? 'var(--accent-leaf)'
                    : 'var(--text-secondary)',
              }}
            >
              {doneCount}/{totalCount}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {section.countdown && (
              <span
                className={`text-[11px] font-semibold tabular-nums inline-flex items-center gap-1 ${
                  section.urgent ? 'animate-pulse' : ''
                }`}
                style={{ color: section.urgent ? 'var(--accent-maple)' : 'var(--text-muted)' }}
                title="Time until reset"
              >
                {section.urgent ? (
                  <AlertTriangle className="w-3 h-3" />
                ) : (
                  <Clock className="w-3 h-3" />
                )}
                {section.countdown}
              </span>
            )}

            {!showArchived && doneCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  onResetFiltered(
                    rawTasks.map((t) => t.id),
                    section.title.toLowerCase()
                  )
                }
                aria-label={`Uncheck all in ${section.title}`}
                title="Uncheck section"
                className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            {!showArchived && (
              <button
                type="button"
                onClick={() =>
                  openCreateModal({
                    resetType: section.resetType,
                    category: section.category,
                  })
                }
                aria-label={`Add task to ${section.title}`}
                title="Add task with full options"
                className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
                style={{ color: section.accent }}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mini progress bar */}
        {!isCollapsed && totalCount > 0 && (
          <div className="h-1 w-full" style={{ backgroundColor: 'var(--bg-surface-alt)' }}>
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${pct}%`,
                backgroundColor: pct === 100 ? 'var(--accent-leaf)' : section.accent,
              }}
            />
          </div>
        )}

        {/* Section Body */}
        {!isCollapsed && (
          <div className="p-2 space-y-1.5">
            <SortableContext
              items={displayTasks.map((t) => t.id)}
              strategy={verticalListSortingStrategy}
            >
              {displayTasks.length === 0 ? (
                <div
                  className="rounded-xl px-3 py-4 text-center text-xs border border-dashed space-y-2"
                  style={{
                    borderColor: isSectionDrop ? 'var(--accent-maple)' : 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <div>
                    {showArchived
                      ? 'No archived tasks.'
                      : activeDragId
                        ? `Drop here to move to ${section.title}`
                        : hiddenDoneCount > 0
                          ? `All ${hiddenDoneCount} completed task${hiddenDoneCount === 1 ? '' : 's'} hidden.`
                          : 'No tasks here yet — add one below or drag a task in.'}
                  </div>
                  {showArchived && (
                    <button
                      type="button"
                      onClick={() => setShowArchived(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold surface-subtle cursor-pointer"
                      style={{ color: 'var(--accent-gold)' }}
                    >
                      Back to Checklist
                    </button>
                  )}
                </div>
              ) : (
                displayTasks.map((task, idx) => (
                  <SortableTaskRow
                    key={task.id}
                    task={task}
                    idx={idx}
                    totalInSection={displayTasks.length}
                    sectionKey={section.key}
                    now={now}
                    resetHourUtc={resetHourUtc}
                    groupMode={groupMode}
                    showArchived={showArchived}
                    organizeMode={organizeMode}
                    isExpanded={expandedTaskIds.has(task.id)}
                    onToggleExpand={() => toggleExpandTask(task.id)}
                    onToggleComplete={() => onToggleComplete(task)}
                    onUpdateCount={(delta) => onUpdateCount(task, delta)}
                    onToggleSubtask={(subId) => onToggleSubtask(task, subId)}
                    onAddSubtask={(title) => onAddSubtask(task, title)}
                    onDeleteSubtask={(subId) => onDeleteSubtask(task, subId)}
                    onTogglePin={() => onTogglePin(task.id)}
                    onEdit={() => openEditModal(task)}
                    onArchive={() => onArchiveTask(task.id, !task.archived)}
                    onDelete={() => onDeleteTask(task.id)}
                    onReorder={(dir) => onReorderTask(task.id, dir)}
                  />
                ))
              )}
            </SortableContext>

            {/* Inline Quick-Add Bar */}
            {!showArchived && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleQuickAdd(section);
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={quickDrafts[section.key] || ''}
                  onChange={(e) =>
                    setQuickDrafts((prev) => ({ ...prev, [section.key]: e.target.value }))
                  }
                  placeholder={`+ Quick add to ${section.title.toLowerCase()}... (Enter)`}
                  className="flex-1 bg-transparent rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1"
                  style={{
                    color: 'var(--text-primary)',
                    border: '1px dashed var(--border-subtle)',
                  }}
                />
                {(quickDrafts[section.key] || '').trim() && (
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer shrink-0"
                    style={{ backgroundColor: section.accent }}
                  >
                    Add
                  </button>
                )}
              </form>
            )}
          </div>
        )}
      </DroppableSectionWrapper>
    );
  };

  const dailySection =
    groupMode === 'reset' && !showArchived
      ? sections.find((s) => s.resetType === 'daily')
      : null;
  const secondarySections =
    groupMode === 'reset' && !showArchived
      ? sections.filter((s) => s.resetType !== 'daily')
      : [];

  return (
    <div className="space-y-4 animate-panel">
      {/* Compact Reset Timers & Progress Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Daily Reset</span>
            <Clock className="w-3.5 h-3.5" style={{ color: 'var(--accent-maple)' }} />
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums font-display" style={{ color: 'var(--accent-maple)' }}>
            {stats.dailyCountdown}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {stats.dailyDone}/{stats.dailyTotal} done · {formatLocalResetTime(resetHourUtc)}
          </div>
        </div>

        <div className="surface-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Weekly (Sun)</span>
            <Clock className="w-3.5 h-3.5" style={{ color: 'var(--accent-gold)' }} />
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums font-display" style={{ color: 'var(--accent-gold)' }}>
            {stats.weeklyCountdown}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {stats.weeklyDone}/{stats.weeklyTotal} done
          </div>
        </div>

        <div className="surface-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Monthly (1st)</span>
            <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums font-display">
            {stats.monthlyCountdown}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {String(resetHourUtc).padStart(2, '0')}:00 UTC anchor
          </div>
        </div>

        <div className="surface-card rounded-2xl p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Total Done</span>
            <span className="tabular-nums font-bold" style={{ color: 'var(--accent-leaf)' }}>
              {overallPct}%
            </span>
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums font-display">
            {stats.totalDone} / {stats.total}
          </div>
          <div className="mt-1.5 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface-alt)' }}>
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${overallPct}%`, backgroundColor: 'var(--accent-leaf)' }}
            />
          </div>
        </div>
      </div>

      {/* View Controls Toolbar */}
      <div className="surface-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[170px]">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tasks..."
              className="input-maple w-full rounded-xl pl-8 pr-2.5 py-1.5 text-xs"
            />
          </div>

          {!showArchived && (
            <div className="inline-flex rounded-xl p-0.5 surface-subtle text-xs font-semibold">
              {(
                [
                  { id: 'reset', label: 'By Reset', icon: LayoutGrid },
                  { id: 'category', label: 'Category', icon: SlidersHorizontal },
                  { id: 'flat', label: 'Flat', icon: List },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGroupMode(id)}
                  className="px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: groupMode === id ? 'var(--accent-maple)' : 'transparent',
                    color: groupMode === id ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          )}

          {!showArchived && (
            <select
              value={doneMode}
              onChange={(e) => setDoneMode(e.target.value as DoneMode)}
              aria-label="Completed task display"
              className="input-maple rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <option value="sink">Done: Sink to bottom</option>
              <option value="keep">Done: Keep in place</option>
              <option value="hide">Done: Hide</option>
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOrganizeMode((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer surface-subtle"
            style={{
              backgroundColor: organizeMode ? 'var(--accent-gold-soft)' : undefined,
              color: organizeMode ? 'var(--accent-gold)' : 'var(--text-secondary)',
              borderColor: organizeMode ? 'var(--accent-gold)' : undefined,
            }}
            title="Always show drag handles and action buttons"
          >
            <GripVertical className="w-3.5 h-3.5" />
            Organize
          </button>

          {(archivedCount > 0 || showArchived) && (
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer surface-subtle"
              style={{ color: showArchived ? 'var(--accent-gold)' : 'var(--text-secondary)' }}
            >
              <Archive className="w-3.5 h-3.5" />
              {showArchived ? 'Back to Checklist' : `Archived (${archivedCount})`}
            </button>
          )}

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--accent-maple)' }}
          >
            <Plus className="w-4 h-4" />
            Add Task
          </button>
        </div>
      </div>

      {/* Board wrapped in dnd-kit DndContext */}
      {activeTasks.length === 0 && !showArchived ? (
        <div className="surface-card rounded-2xl p-10 text-center space-y-3">
          <p className="font-display text-lg font-semibold">Your checklist is empty</p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Add your own custom tasks or load the MapleStory Classic starter pack and customize from there.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent-maple)' }}
            >
              + Add Custom Task
            </button>
            <button
              type="button"
              onClick={onImportStarters}
              className="px-4 py-2 rounded-xl text-sm font-semibold surface-subtle cursor-pointer"
            >
              Load Starter Tasks
            </button>
          </div>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            setActiveDragId(null);
            setOverSectionKey(null);
          }}
        >
          {groupMode === 'reset' && !showArchived && dailySection ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <div className="space-y-4">{renderSectionCard(dailySection)}</div>
              <div className="space-y-4">{secondarySections.map(renderSectionCard)}</div>
            </div>
          ) : (
            <div
              className={
                groupMode === 'category' && !showArchived
                  ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start'
                  : 'space-y-4'
              }
            >
              {sections.map(renderSectionCard)}
            </div>
          )}

          {createPortal(
            <DragOverlay
              dropAnimation={{
                duration: 180,
                easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
              }}
            >
              {activeDragTask ? (
                <div
                  className="rounded-xl px-2.5 py-2 flex items-center gap-2 shadow-2xl cursor-grabbing"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: `1.5px solid ${RESET_ACCENT[activeDragTask.resetType]}`,
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="shrink-0 p-0.5" style={{ color: 'var(--text-muted)' }}>
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <div
                    className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isTaskCompleted(activeDragTask, now, resetHourUtc)
                        ? 'var(--accent-leaf)'
                        : 'transparent',
                      border: `2px solid ${
                        isTaskCompleted(activeDragTask, now, resetHourUtc)
                          ? 'var(--accent-leaf)'
                          : 'var(--border-strong)'
                      }`,
                      color: '#ffffff',
                    }}
                  >
                    {isTaskCompleted(activeDragTask, now, resetHourUtc) && (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    )}
                  </div>
                  <span className="text-sm font-semibold truncate">{activeDragTask.title}</span>
                </div>
              ) : null}
            </DragOverlay>,
            document.body
          )}
        </DndContext>
      )}

      {!showArchived && activeTasks.length > 0 && (
        <p className="text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Drag any task handle (works with mouse, touch, or keyboard) to reorder or drop across sections to change its{' '}
          {groupMode === 'category' ? 'category' : 'reset cycle'}.
        </p>
      )}

      {/* Add / Edit Task Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="surface-card rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-4 animate-panel"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">
                {form.id ? 'Edit Task' : 'New Checklist Task'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="e.g., Daily Bosses"
                  className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Notes / Subtext (URLs auto-linkify)
                </label>
                <input
                  type="text"
                  value={form.subtext}
                  onChange={(e) => setForm((f) => ({ ...f, subtext: e.target.value }))}
                  placeholder="Optional reminder or https://... guide link"
                  className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Category
                  </label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    placeholder="Dailies, Bosses..."
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Reset Schedule
                  </label>
                  <select
                    value={form.resetType}
                    onChange={(e) => setForm((f) => ({ ...f, resetType: e.target.value as ResetType }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {RESET_TYPES.map((rt) => (
                      <option key={rt.value} value={rt.value}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Times per reset
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    disabled={form.subtasks.length > 0}
                    value={form.targetCount}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, targetCount: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums disabled:opacity-50"
                  />
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {form.subtasks.length > 0
                      ? 'Controlled by sub-tasks'
                      : 'Set >1 for a counter (e.g., 0/3)'}
                  </span>
                </div>

                <label className="flex items-center gap-2 surface-subtle rounded-xl px-3 py-2 cursor-pointer mb-4">
                  <input
                    type="checkbox"
                    checked={form.pinned}
                    onChange={(e) => setForm((f) => ({ ...f, pinned: e.target.checked }))}
                    className="w-4 h-4 accent-amber-400 cursor-pointer"
                  />
                  <span className="text-xs font-semibold">Pin to top</span>
                </label>
              </div>

              {/* Sub-tasks editor inside modal */}
              <div className="space-y-2 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sub-tasks (optional)
                </label>
                {form.subtasks.map((sub) => (
                  <div key={sub.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={sub.title}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          subtasks: f.subtasks.map((s) =>
                            s.id === sub.id ? { ...s, title: e.target.value } : s
                          ),
                        }))
                      }
                      className="input-maple flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          subtasks: f.subtasks.filter((s) => s.id !== sub.id),
                        }))
                      }
                      className="p-1.5 rounded-lg cursor-pointer"
                      style={{ color: 'var(--accent-danger)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={form.newSubtaskTitle}
                    onChange={(e) => setForm((f) => ({ ...f, newSubtaskTitle: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && form.newSubtaskTitle.trim()) {
                        e.preventDefault();
                        setForm((f) => ({
                          ...f,
                          subtasks: [
                            ...f.subtasks,
                            { id: createId(), title: f.newSubtaskTitle.trim(), completedAt: null },
                          ],
                          newSubtaskTitle: '',
                        }));
                      }
                    }}
                    placeholder="e.g., Balrog, Papulatus... (Enter)"
                    className="input-maple flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!form.newSubtaskTitle.trim()) return;
                      setForm((f) => ({
                        ...f,
                        subtasks: [
                          ...f.subtasks,
                          { id: createId(), title: f.newSubtaskTitle.trim(), completedAt: null },
                        ],
                        newSubtaskTitle: '',
                      }));
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold surface-subtle cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>

              {(form.resetType === 'weekly' || form.resetType === 'biweekly') && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Reset Day (UTC)
                  </label>
                  <select
                    value={form.dayOfWeek}
                    onChange={(e) => setForm((f) => ({ ...f, dayOfWeek: Number(e.target.value) }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {WEEKDAYS.map((day, i) => (
                      <option key={day} value={i}>
                        {day} ({String(resetHourUtc).padStart(2, '0')}:00 UTC)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {form.resetType === 'monthly' && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Day of Month (1–28)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={form.dayOfMonth}
                    onChange={(e) => setForm((f) => ({ ...f, dayOfMonth: Number(e.target.value) }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              )}

              {form.resetType === 'interval' && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Cooldown (hours after check-off)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={form.intervalHours}
                    onChange={(e) => setForm((f) => ({ ...f, intervalHours: Number(e.target.value) }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold surface-subtle cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent-maple)' }}
              >
                {form.id ? 'Save Changes' : 'Add Task'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
