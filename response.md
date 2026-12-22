No backend or CSS changes are needed—`fetchAssessments`, `fetchContests`, `openQuizWindow`, and the table styles are already in place. Here are the updates to `frontend/src/screens/AcademicsScreen.tsx` to add **Quizzes** and **Contests** tabs per subject (including combined subject groups).

---

### `frontend/src/screens/AcademicsScreen.tsx`

1. **Update imports from `../services/bridge`:**

```tsx
import {
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchContests,
  openAssignmentWindow,
  openLectureWindow,
  openQuizWindow,
  type AssessmentItem,
  type AssignmentItem,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
} from '../services/bridge';

```

2. **Update the tab and filter types:**

```tsx
type SubjectTab = 'lectures' | 'resources' | 'assignments' | 'quizzes' | 'contests';
type AssignmentFilter = 'all' | 'pending' | 'submitted';
type AttemptFilter = 'all' | 'attempted' | 'missed';

```

3. **Add state for quizzes, contests, and their filters** right below `loadingAssignments`:

```tsx
  const [quizFilter, setQuizFilter] = useState<AttemptFilter>('all');
  const [contestFilter, setContestFilter] = useState<AttemptFilter>('all');

  const [assessments, setAssessments] = useState<AssessmentItem[] | null>(null);
  const [contests, setContests] = useState<ContestItem[] | null>(null);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [loadingContests, setLoadingContests] = useState(false);

```

4. **Reset them on batch change** inside the `useEffect([activeBatch])` block:

```tsx
    setAssessments(null);
    setContests(null);

```

5. **Extend the lazy data-fetching `useEffect`** to load quizzes and contests on tab open:

```tsx
    } else if (activeTab === 'quizzes' && assessments === null) {
      setLoadingQuizzes(true);
      fetchAssessments(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setAssessments(data);
        })
        .catch((err) => {
          if (!cancelled) setError(String(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingQuizzes(false);
        });
    } else if (activeTab === 'contests' && contests === null) {
      setLoadingContests(true);
      fetchContests(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setContests(data);
        })
        .catch((err) => {
          if (!cancelled) setError(String(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingContests(false);
        });
    }

```

Include `assessments, contests` in that `useEffect`'s dependency array.

6. **Add `subjectQuizzes` and `subjectContests` memos** right below `subjectAssignments`:

```tsx
  const subjectQuizzes = useMemo(() => {
    if (!assessments || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    const rows = assessments.filter((q) => hashSet.has(q.course.hash));
    if (quizFilter === 'attempted') {
      return rows.filter((q) => Boolean(q.course_user_assessment_mapping?.completed));
    }
    if (quizFilter === 'missed') {
      return rows.filter((q) => !q.course_user_assessment_mapping?.completed);
    }
    return rows;
  }, [assessments, selectedItem, quizFilter]);

  const subjectContests = useMemo(() => {
    if (!contests || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    const toMs = (val?: string | null) => {
      if (!val) return 0;
      if (/^\d+$/.test(val)) {
        const n = Number(val);
        return n > 1e12 ? n : n * 1000;
      }
      const parsed = Date.parse(val);
      return Number.isNaN(parsed) ? 0 : parsed;
    };

    const sorted = contests
      .filter((c) => hashSet.has(c.course_hash))
      .sort((a, b) => toMs(b.date) - toMs(a.date));

    if (contestFilter === 'attempted') return sorted.filter((c) => c.attempted);
    if (contestFilter === 'missed') return sorted.filter((c) => !c.attempted);
    return sorted;
  }, [contests, selectedItem, contestFilter]);

```

7. **Add the two new tabs to the `.academics-tabs` array:**

```tsx
                [
                  { id: 'lectures', label: 'Lectures' },
                  { id: 'resources', label: 'Notes & Resources' },
                  { id: 'assignments', label: 'Assignments' },
                  { id: 'quizzes', label: 'Quizzes' },
                  { id: 'contests', label: 'Contests' },
                ] as const

```

8. **Render the `quizzes` and `contests` panes** inside `<AnimatePresence initial="{false}" mode="wait">` right after the `assignments` pane:

```tsx
              {activeTab === 'quizzes' && (
                <motion.div
                  key="tab-quizzes"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
                  <div className="detail-toolbar">
                    <div className="detail-pills">
                      {(['all', 'attempted', 'missed'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          className={`detail-pill${quizFilter === tab ? ' is-active' : ''}`}
                          onClick={() => setQuizFilter(tab)}
                        >
                          {tab[0].toUpperCase() + tab.slice(1)}
                        </button>
                      ))}
                    </div>
                    <span className="detail-count">{subjectQuizzes.length} quizzes</span>
                  </div>

                  <div className="detail-table">
                    <div className="detail-table-head detail-cols-assignments">
                      <span>QUIZ</span>
                      <span>DATE</span>
                      <span>STATUS</span>
                      <span>SCORE</span>
                    </div>
                    {loadingQuizzes && !assessments ? (
                      <div className="detail-empty">Loading quizzes...</div>
                    ) : subjectQuizzes.length === 0 ? (
                      <div className="detail-empty">No quizzes found for this subject.</div>
                    ) : (
                      subjectQuizzes.map((q) => {
                        const mapping = q.course_user_assessment_mapping;
                        const attempted = Boolean(mapping?.completed);
                        return (
                          <button
                            key={q.hash}
                            type="button"
                            className="detail-table-row detail-row-btn detail-cols-assignments"
                            onClick={() =>
                              openQuizWindow(q.course.hash, q.hash, q.title).catch(() => {})
                            }
                          >
                            <div className="detail-cell-main">
                              <span className="detail-row-title">
                                {q.title}
                                <ExternalLink size={12} className="detail-inline-icon" />
                              </span>
                              {selectedItem.isCombined && (
                                <span className="detail-row-sub">
                                  {q.course.short_display_name || q.course.title}
                                </span>
                              )}
                            </div>
                            <span className="detail-cell-muted">
                              {formatShortDate(q.start_timestamp || q.end_timestamp)}
                            </span>
                            <span
                              className={`detail-status${attempted ? ' is-good' : ' is-missed'}`}
                            >
                              {attempted ? 'ATTEMPTED' : 'MISSED'}
                            </span>
                            <span className="detail-cell-muted">
                              {mapping && mapping.total_question_count
                                ? `${mapping.solved_question_count ?? 0} / ${mapping.total_question_count}`
                                : '—'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}

              {activeTab === 'contests' && (
                <motion.div
                  key="tab-contests"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
                  <div className="detail-toolbar">
                    <div className="detail-pills">
                      {(['all', 'attempted', 'missed'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          className={`detail-pill${contestFilter === tab ? ' is-active' : ''}`}
                          onClick={() => setContestFilter(tab)}
                        >
                          {tab[0].toUpperCase() + tab.slice(1)}
                        </button>
                      ))}
                    </div>
                    <span className="detail-count">{subjectContests.length} contests</span>
                  </div>

                  <div className="detail-table">
                    <div className="detail-table-head detail-cols-assignments">
                      <span>CONTEST</span>
                      <span>DATE</span>
                      <span>STATUS</span>
                      <span>SCORE</span>
                    </div>
                    {loadingContests && !contests ? (
                      <div className="detail-empty">Loading contests...</div>
                    ) : subjectContests.length === 0 ? (
                      <div className="detail-empty">No contests found for this subject.</div>
                    ) : (
                      subjectContests.map((c) => (
                        <button
                          key={`${c.kind}-${c.hash}`}
                          type="button"
                          className="detail-table-row detail-row-btn detail-cols-assignments"
                          onClick={() => {
                            if (!c.course_hash) return;
                            if (c.kind === 'quiz') {
                              openQuizWindow(c.course_hash, c.hash, c.title).catch(() => {});
                            } else {
                              openAssignmentWindow(c.course_hash, c.hash, c.title).catch(() => {});
                            }
                          }}
                        >
                          <div className="detail-cell-main">
                            <span className="detail-row-title">
                              {c.title}
                              <ExternalLink size={12} className="detail-inline-icon" />
                            </span>
                            <span className="detail-row-sub">
                              {selectedItem.isCombined ? `${c.course_name} · ` : ''}
                              {c.kind === 'quiz' ? 'Quiz Contest' : 'Coding Contest'}
                            </span>
                          </div>
                          <span className="detail-cell-muted">{formatShortDate(c.date)}</span>
                          <span
                            className={`detail-status${c.attempted ? ' is-good' : ' is-missed'}`}
                          >
                            {c.attempted ? 'ATTEMPTED' : 'MISSED'}
                          </span>
                          <span className="detail-cell-muted">
                            {c.total > 0 ? `${c.earned} / ${c.total}` : '—'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </motion.div>
              )}

```
