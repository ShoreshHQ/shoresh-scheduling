/** The left menu as a person uses it in the walks. */
import type { Page } from "playwright-core";

/**
 * A screen from the left menu. On a schedule screen the menu is folded to its icons (Greg,
 * 2026-12-30): a screen it has no icon for is reached through the arrow that opens it full.
 */
export async function menuGo(page: Page, screen: string): Promise<void> {
  await page.locator("c-menu nav").first().waitFor();
  const item = page.locator(`c-menu [data-screen="${screen}"]`);
  const open = page.locator('c-menu [data-id="menu-open"]');
  // A window just widened folds a schedule screen's menu once the page hears of it: the entry seen a
  // moment ago may go. Try it; if it went, open the folded menu and choose again.
  try {
    await item.click({ timeout: 2000 });
  } catch {
    await open.click();
    await item.click();
  }
}
