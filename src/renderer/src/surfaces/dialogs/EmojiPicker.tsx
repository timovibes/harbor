import { useId } from 'react'

export const EMOJI = [
  '🏠', '💼', '📚', '🎨', '🎧', '🎬', '🎮', '✈️', '🛒', '💬', '📈', '🧪',
  '💡', '🔧', '💻', '📷', '✏️', '🗂️', '🌱', '🌿', '🌻', '🍋', '🍓', '🥐',
  '☕', '🍵', '🐙', '🦊', '🐢', '🐝', '🌊', '⛵', '🏔️', '🌙', '☀️', '⭐',
  '🔥', '❄️', '💜', '🎯', '🏃', '⚽', '🎹', '🧩', '🪴', '🏡', '🎓', '🚀'
]

export function EmojiPicker({ value, onChange }: { value: string; onChange(emoji: string): void }) {
  const name = useId()
  const choices = EMOJI.includes(value) ? EMOJI : [value, ...EMOJI]
  return (
    <fieldset className="choice-group">
      <legend>Icon</legend>
      <div className="emoji-grid">
        {choices.map((emoji) => (
          <label key={emoji}>
            <input type="radio" name={name} checked={emoji === value} onChange={() => onChange(emoji)} />
            <span>{emoji}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
