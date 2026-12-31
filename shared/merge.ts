/**
 * What a document is called after two devices have had a say. `was` is the name they last agreed on. Whoever kept that
 * name has said nothing about it, so moving a window never undoes a new name. Only if both gave it another one does the later one win.
 */
export const named = (was: string | undefined, mine: string, theirs: string, mineIsLater: boolean): string =>
  was !== undefined && mine === was ? theirs : was !== undefined && theirs === was ? mine : mineIsLater ? mine : theirs;
