import { copyRoomCode, SYSTEM_COPY_CONFIRM_API, systemConfirmsCopy } from '../copyCode';

/**
 * T1 (rooms spec 19.5): copying the room's code says "הקוד הועתק" once. Android 13 and up shows its own
 * clipboard confirmation for every copy, so there the app's toast would be a second one over the header; only a
 * screen reader hears the app's line. Elsewhere the app's toast is the confirmation.
 */
describe('T1 one confirmation for a copied code', () => {
  it('Android 13 (API 33) and up confirms a copy itself; older Android and iOS do not', () => {
    expect(SYSTEM_COPY_CONFIRM_API).toBe(33);
    expect(systemConfirmsCopy('android', 33)).toBe(true);
    expect(systemConfirmsCopy('android', 35)).toBe(true);
    expect(systemConfirmsCopy('android', '34')).toBe(true);
    expect(systemConfirmsCopy('android', 32)).toBe(false);
    expect(systemConfirmsCopy('ios', '18.2')).toBe(false);
  });

  it('where the system confirms: the code copied, no toast, the line said to a screen reader', async () => {
    const setString = jest.fn(async () => true);
    const toast = jest.fn();
    const announce = jest.fn();
    await copyRoomCode('K7M4QX', 'הקוד הועתק', { setString, toast, announce, systemConfirms: true });
    expect(setString).toHaveBeenCalledWith('K7M4QX');
    expect(toast).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('הקוד הועתק');
  });

  it('where it does not: the app’s toast, once', async () => {
    const setString = jest.fn(async () => true);
    const toast = jest.fn();
    const announce = jest.fn();
    await copyRoomCode('K7M4QX', 'הקוד הועתק', { setString, toast, announce, systemConfirms: false });
    expect(toast.mock.calls).toEqual([['הקוד הועתק']]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('a copy that failed confirms nothing', async () => {
    const toast = jest.fn();
    const announce = jest.fn();
    await expect(
      copyRoomCode('K7M4QX', 'הקוד הועתק', {
        setString: () => Promise.reject(new Error('no clipboard')),
        toast,
        announce,
        systemConfirms: false,
      }),
    ).rejects.toThrow('no clipboard');
    expect(toast).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });
});
