import './Kbd.css'

/** "Ctrl+Shift+T" drawn as key caps. A trailing plus is the plus key itself. */
export function Kbd({ keys }: { keys: string }) {
  return (
    <span className="kbd">
      {keys.split(/\+(?!$)/).map((key, i) => (
        <kbd key={i}>{key}</kbd>
      ))}
    </span>
  )
}
