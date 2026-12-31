import { useEffect, useRef } from 'react'
import { basicSetup, EditorView } from 'codemirror'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { stex } from '@codemirror/legacy-modes/mode/stex'

export function Latex({
  text,
  change,
  apply,
}: {
  text: string
  change: (s: string) => void
  apply: () => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const handles = useRef({ change, apply })
  handles.current = { change, apply }
  useEffect(() => {
    // CodeMirror uses logical lines. Preserve the file's native newline convention.
    const separator = text.includes('\r\n') ? '\r\n' : '\n'
    const view = new EditorView({
      parent: element.current!,
      doc: text,
      extensions: [
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        syntaxHighlighting(
          HighlightStyle.define([
            {
              tag: [tags.tagName, tags.typeName, tags.namespace, tags.macroName],
              color: 'var(--tex-tag, #006341)',
            },
            { tag: [tags.keyword, tags.atom, tags.number], color: 'var(--tex-keyword, #114f8b)' },
            { tag: [tags.string, tags.escape], color: 'var(--tex-string, #742d6a)' },
            { tag: tags.comment, color: 'var(--tex-comment, #735324)', fontStyle: 'italic' },
          ]),
        ),
        EditorView.contentAttributes.of({
          'aria-label': 'LaTeX source',
          tabindex: '0',
          spellcheck: 'false',
          autocorrect: 'off',
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) handles.current.change(u.state.doc.sliceString(0, u.state.doc.length, separator))
        }),
        EditorView.domEventHandlers({
          keydown: (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              handles.current.apply()
              return true
            }
            return false
          },
        }),
        basicSetup,
      ],
    })
    return () => view.destroy()
  }, [])
  return <div className="latex-input" ref={element} />
}
