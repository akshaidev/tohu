import { useEffect, useRef } from 'react';
import {
  Compartment,
  EditorState,
  type Extension,
} from '@codemirror/state';
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  HighlightStyle,
} from '@codemirror/language';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from '@codemirror/search';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { sql } from '@codemirror/lang-sql';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';

export interface CodeEditorProps {
  value: string;
  languageId?: number | null;
  theme?: 'dawn' | 'moonlit';
  fontSize?: number;
  tabSize?: number;
  wordWrap?: boolean;
  readOnly?: boolean;
  minHeight?: string;
  ariaLabel?: string;
  onChange?: (next: string) => void;
  onRun?: () => void;
  onSubmit?: () => void;
  onSave?: () => void;
}

function getLanguageExtension(languageId?: number | null): Extension {
  switch (languageId) {
    case 71:
    case 2000:
      return python();
    case 1999:
      return javascript();
    case 74:
      return javascript({ typescript: true });
    case 50:
    case 54:
    case 3009:
    case 3011:
      return cpp();
    case 62:
      return java();
    case 73:
      return rust();
    case 60:
      return go();
    case 82:
    case 2001:
    case 2004:
      return sql();
    case 1:
    case 15:
      return html();
    case 16:
      return css();
    default:
      return [];
  }
}

const dawnHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#2e5c3a', fontWeight: '600' },
  { tag: [t.controlKeyword, t.operatorKeyword], color: '#2e5c3a', fontWeight: '600' },
  { tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName], color: '#212e22' },
  { tag: [t.function(t.variableName), t.labelName], color: '#1a647f' },
  { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: '#7b5418' },
  { tag: [t.definition(t.name), t.separator], color: '#243a28' },
  {
    tag: [t.typeName, t.className, t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
    color: '#95423a',
  },
  { tag: [t.operator, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: '#6b5c28' },
  { tag: [t.meta, t.comment], color: '#7e7b69', fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.bool, color: '#95423a', fontWeight: '600' },
  { tag: [t.processingInstruction, t.string, t.inserted], color: '#8a5d14' },
  { tag: t.invalid, color: '#b43c3c', textDecoration: 'underline' },
]);

const moonlitHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#8edcf5', fontWeight: '600' },
  { tag: [t.controlKeyword, t.operatorKeyword], color: '#8edcf5', fontWeight: '600' },
  { tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName], color: '#e6edf5' },
  { tag: [t.function(t.variableName), t.labelName], color: '#7fd4b3' },
  { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: '#f0d096' },
  { tag: [t.definition(t.name), t.separator], color: '#d4e8f4' },
  {
    tag: [t.typeName, t.className, t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
    color: '#f2a29b',
  },
  { tag: [t.operator, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: '#b8d7e8' },
  { tag: [t.meta, t.comment], color: '#7488a3', fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.bool, color: '#f2a29b', fontWeight: '600' },
  { tag: [t.processingInstruction, t.string, t.inserted], color: '#e8d9c5' },
  { tag: t.invalid, color: '#f28b82', textDecoration: 'underline' },
]);

function buildThemeExtension(isDark: boolean, fontSize: number): Extension {
  const editorTheme = EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: 'transparent',
        color: isDark ? '#e6edf5' : '#212e22',
        fontSize: `${fontSize}px`,
        fontFamily:
          'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        overflow: 'auto',
        fontFamily: 'inherit',
        lineHeight: '1.62',
        padding: '10px 0 24px',
      },
      '.cm-content': {
        caretColor: isDark ? '#8edcf5' : '#2e5c3a',
        padding: '0 12px 0 6px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: isDark ? '#8edcf5' : '#2e5c3a',
        borderLeftWidth: '1.75px',
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        color: isDark ? 'rgba(167, 184, 204, 0.48)' : 'rgba(74, 87, 70, 0.48)',
        borderRight: isDark
          ? '1px solid rgba(237, 242, 247, 0.08)'
          : '1px solid rgba(139, 114, 70, 0.14)',
        paddingLeft: '6px',
        paddingRight: '4px',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        minWidth: '2.2em',
        padding: '0 6px 0 2px',
        fontSize: '0.88em',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-foldGutter .cm-gutterElement': {
        padding: '0 3px',
      },
      '.cm-activeLine': {
        backgroundColor: isDark
          ? 'rgba(142, 220, 245, 0.055)'
          : 'rgba(98, 119, 90, 0.065)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'transparent',
        color: isDark ? '#8edcf5' : '#2e5c3a',
        fontWeight: '600',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: isDark
          ? 'rgba(142, 220, 245, 0.22)'
          : 'rgba(74, 112, 74, 0.18)',
      },
      '.cm-selectionMatch': {
        backgroundColor: isDark
          ? 'rgba(232, 217, 197, 0.16)'
          : 'rgba(169, 134, 72, 0.18)',
        borderRadius: '3px',
      },
      '.cm-matchingBracket, .cm-nonmatchingBracket': {
        backgroundColor: isDark
          ? 'rgba(142, 220, 245, 0.18)'
          : 'rgba(98, 119, 90, 0.18)',
        outline: isDark
          ? '1px solid rgba(142, 220, 245, 0.42)'
          : '1px solid rgba(58, 82, 54, 0.36)',
        borderRadius: '2px',
      },
      '.cm-panels': {
        backgroundColor: isDark ? 'rgba(15, 22, 35, 0.96)' : 'rgba(250, 246, 236, 0.96)',
        color: isDark ? '#edf2f7' : '#212e22',
        borderBottom: isDark
          ? '1px solid rgba(237, 242, 247, 0.12)'
          : '1px solid rgba(139, 114, 70, 0.22)',
      },
      '.cm-panel.cm-search': {
        padding: '6px 10px',
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
      },
      '.cm-panel.cm-search input, .cm-panel.cm-search button': {
        fontFamily: 'var(--font-sans)',
        borderRadius: '6px',
        border: isDark
          ? '1px solid rgba(237, 242, 247, 0.18)'
          : '1px solid rgba(139, 114, 70, 0.25)',
        backgroundColor: isDark ? 'rgba(9, 14, 22, 0.72)' : 'rgba(244, 238, 224, 0.85)',
        color: isDark ? '#edf2f7' : '#212e22',
        backgroundImage: 'none',
        padding: '2px 8px',
      },
      '.cm-tooltip': {
        borderRadius: '10px',
        border: isDark
          ? '1px solid rgba(237, 242, 247, 0.15)'
          : '1px solid rgba(139, 114, 70, 0.24)',
        backgroundColor: isDark ? 'rgba(15, 22, 35, 0.96)' : 'rgba(250, 246, 236, 0.96)',
        color: isDark ? '#edf2f7' : '#212e22',
        boxShadow: isDark
          ? '0 14px 32px rgba(0, 0, 0, 0.5)'
          : '0 14px 32px rgba(45, 52, 36, 0.18)',
        overflow: 'hidden',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: isDark
          ? 'rgba(142, 220, 245, 0.18)'
          : 'rgba(98, 119, 90, 0.16)',
        color: isDark ? '#edf2f7' : '#212e22',
      },
    },
    { dark: isDark }
  );

  return [
    editorTheme,
    syntaxHighlighting(isDark ? moonlitHighlight : dawnHighlight, { fallback: true }),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  ];
}

function isMoonlitTheme(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.dataset.theme === 'moonlit'
  );
}

export function CodeEditor({
  value,
  languageId,
  theme,
  fontSize = 13.5,
  tabSize = 4,
  wordWrap = false,
  readOnly = false,
  minHeight,
  ariaLabel = 'Code editor',
  onChange,
  onRun,
  onSubmit,
  onSave,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const onSubmitRef = useRef(onSubmit);
  const onSaveRef = useRef(onSave);
  const fontSizeRef = useRef(fontSize);
  const themeRef = useRef(theme);
  const isSyncingRef = useRef(false);

  const langComp = useRef(new Compartment());
  const themeComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const tabComp = useRef(new Compartment());
  const readOnlyComp = useRef(new Compartment());

  useEffect(() => {
    onChangeRef.current = onChange;
    onRunRef.current = onRun;
    onSubmitRef.current = onSubmit;
    onSaveRef.current = onSave;
    fontSizeRef.current = fontSize;
    themeRef.current = theme;
  }, [onChange, onRun, onSubmit, onSave, fontSize, theme]);

  useEffect(() => {
    if (!hostRef.current) return;

    const actionKeymap = keymap.of([
      {
        key: 'Mod-Enter',
        run: () => {
          if (onRunRef.current) {
            onRunRef.current();
            return true;
          }
          return false;
        },
      },
      {
        key: 'Mod-Shift-Enter',
        run: () => {
          if (onSubmitRef.current) {
            onSubmitRef.current();
            return true;
          }
          return false;
        },
      },
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          if (onSaveRef.current) {
            onSaveRef.current();
            return true;
          }
          return false;
        },
      },
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        actionKeymap,
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        EditorView.contentAttributes.of({
          'aria-label': ariaLabel,
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isSyncingRef.current && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        langComp.current.of(getLanguageExtension(languageId)),
        themeComp.current.of(
          buildThemeExtension(
            theme ? theme === 'moonlit' : isMoonlitTheme(),
            fontSize
          )
        ),
        wrapComp.current.of(wordWrap ? EditorView.lineWrapping : []),
        tabComp.current.of([
          EditorState.tabSize.of(tabSize),
          indentUnit.of(' '.repeat(tabSize)),
        ]),
        readOnlyComp.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    const observer = new MutationObserver(() => {
      if (themeRef.current) return;
      view.dispatch({
        effects: themeComp.current.reconfigure(
          buildThemeExtension(isMoonlitTheme(), fontSizeRef.current)
        ),
      });
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    return () => {
      observer.disconnect();
      view.destroy();
      viewRef.current = null;
    };
    // Initial mount only; dynamic props reconfigure via compartments below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      isSyncingRef.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
      isSyncingRef.current = false;
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: langComp.current.reconfigure(getLanguageExtension(languageId)),
    });
  }, [languageId]);

  useEffect(() => {
    const isDark = theme ? theme === 'moonlit' : isMoonlitTheme();
    viewRef.current?.dispatch({
      effects: themeComp.current.reconfigure(buildThemeExtension(isDark, fontSize)),
    });
  }, [fontSize, theme]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapComp.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: tabComp.current.reconfigure([
        EditorState.tabSize.of(tabSize),
        indentUnit.of(' '.repeat(tabSize)),
      ]),
    });
  }, [tabSize]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlyComp.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  return (
    <div
      ref={hostRef}
      className={`cp-cm-host${readOnly ? ' is-readonly' : ''}`}
      style={minHeight ? { minHeight } : undefined}
    />
  );
}
