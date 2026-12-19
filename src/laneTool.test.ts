import { beforeEach, describe, expect, it } from 'vitest';
import { hoverLanes, pickLaneTool, useLaneTool } from './laneTool';

describe('the lane tools (issue #46)', () => {
  beforeEach(() => useLaneTool.setState({ tool: 'select', locked: false }));
  it('hovering the lanes picks the comp tool, leaving them the arrow', () => {
    hoverLanes(true);
    expect(useLaneTool.getState().tool).toBe('comp');
    hoverLanes(false);
    expect(useLaneTool.getState().tool).toBe('select');
  });
  it('the arrow chosen by hand stays until the comp tool is chosen', () => {
    pickLaneTool('select');
    hoverLanes(true);
    expect(useLaneTool.getState().tool).toBe('select');
    pickLaneTool('comp');
    expect(useLaneTool.getState()).toEqual({ tool: 'comp', locked: false });
    hoverLanes(true);
    expect(useLaneTool.getState().tool).toBe('comp');
  });
});
