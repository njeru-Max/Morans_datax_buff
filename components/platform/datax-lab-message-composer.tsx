
'use client'

import { useRef, useState } from 'react'
import { sendDataXLabMessage } from '@/app/actions/data-x-lab'

const EMOJIS = [
  '😀', '😂', '😊', '😍', '🥳', '🤔',
  '👍', '👏', '🙏', '❤️', '🔥', '🎉',
  '✅', '💡', '🚀', '📊', '💻', '🙌',
]

export function DataXLabMessageComposer({
  roomId,
}: {
  roomId: string
}) {
  const [showEmojis, setShowEmojis] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  function insertEmoji(emoji: string) {
    const textarea = textareaRef.current

    if (!textarea) return

    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const currentValue = textarea.value

    const nextValue =
      currentValue.slice(0, start) +
      emoji +
      currentValue.slice(end)

    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set

    setter?.call(textarea, nextValue)
    textarea.dispatchEvent(
      new Event('input', { bubbles: true }),
    )

    textarea.focus()

    const cursorPosition = start + emoji.length
    textarea.setSelectionRange(cursorPosition, cursorPosition)
    setShowEmojis(false)
  }

  return (
    <form
      action={sendDataXLabMessage}
      className="dashboard-form datax-lab-room-form"
    >
      <input type="hidden" name="roomId" value={roomId} />

      <label htmlFor="lab-message-body">Your message</label>

      <textarea
        ref={textareaRef}
        id="lab-message-body"
        name="body"
        maxLength={2000}
        minLength={1}
        placeholder="Write a message for your Lab room..."
        required
        rows={4}
      />

      <div className="datax-lab-emoji-tools">
        <button
          type="button"
          aria-expanded={showEmojis}
          aria-controls="datax-lab-emoji-picker"
          onClick={() => setShowEmojis((visible) => !visible)}
        >
          😊 Add emoji
        </button>
      </div>

      {showEmojis && (
        <div
          id="datax-lab-emoji-picker"
          className="datax-lab-emoji-picker"
          aria-label="Choose an emoji"
        >
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="datax-lab-emoji-option"
              aria-label={`Insert ${emoji}`}
              onClick={() => insertEmoji(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      <p className="form-note">
        Maximum 2,000 characters. Messages are saved to the database.
      </p>

      <button type="submit">Send message</button>
    </form>
  )
}
