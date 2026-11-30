import { claimClick } from '@bric/rex-page-events/browser'

import { type BlockClick } from './clicks.mjs'
import { LINK_SELECTOR } from './types.mjs'

export function claimLinkClick(click: BlockClick, container: Element, blockType: string | null, unclaimedBlockTypes: string[]): void {
  const link = click.target?.closest(LINK_SELECTOR)

  if (link === null || link === undefined || container.contains(link) === false) {
    return
  }

  if (blockType !== null && unclaimedBlockTypes.includes(blockType)) {
    return
  }

  claimClick(click.clickId)
}
