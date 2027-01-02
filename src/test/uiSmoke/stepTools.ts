import { expect, type Locator } from '@playwright/test';

/**
 * Presses one of the things done to a step besides its settings (skip, earlier, later, a step after it, remove): they
 * are in the step's …, whose form is opened first unless it is this step's already.
 */
export async function pressStepTool(chip: Locator, action: 'step-bypass' | 'step-earlier' | 'step-later' | 'step-insert' | 'step-remove'): Promise<void> {
    const tool = chip.page().locator(`[data-step-form="${await chip.getAttribute('data-step-id')}"] [data-action="${action}"]`);
    // (A bar written again while the page is still opening takes a press with it: pressed again then.)
    await expect(async () => {
        if (!await tool.count()) await chip.locator('[data-action="step-settings"]').click();
        await expect(tool).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tool.click();
}
