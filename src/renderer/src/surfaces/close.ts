import { useUi } from '../store'

// Scrim gives focus back to where it was, so closing only has to change the state.
export const closeCommandBar = (): void => useUi.setState({ commandBar: null })
export const closePanel = (): void => useUi.setState({ panel: null })
export const closeDialog = (): void => useUi.setState({ dialog: null })
