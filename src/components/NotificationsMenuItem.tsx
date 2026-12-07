'use client';

import { Menu } from '@chakra-ui/react';
import { LuBell, LuBellOff } from 'react-icons/lu';
import { showError } from '@/lib/notify';
import { disablePush, enablePush, type PushState } from '@/lib/push';
import { usePushState } from '@/lib/usePushState';
import { toaster } from '@/components/ui/toaster-instance';

const LABEL: Record<PushState, string> = {
  unsupported: 'Ilmoitukset: asenna sovellus kotivalikkoon',
  denied: 'Ilmoitukset estetty selaimen asetuksissa',
  off: 'Ota ilmoitukset käyttöön',
  on: 'Poista ilmoitukset käytöstä',
};

/** Turns Web Push notifications on or off for this device. */
export function NotificationsMenuItem() {
  const [state, setState] = usePushState();

  const toggle = async () => {
    try {
      const next = state === 'on' ? await disablePush() : await enablePush();
      setState(next);
      if (next === 'on') toaster.success({ title: 'Ilmoitukset käytössä' });
    } catch (error) {
      showError('Ilmoitusten asetus epäonnistui', error);
    }
  };

  const usable = state === 'on' || state === 'off';
  return (
    <Menu.Item value="notifications" disabled={!usable} onClick={toggle}>
      {state === 'on' ? <LuBellOff /> : <LuBell />}
      {state ? LABEL[state] : 'Ilmoitukset'}
    </Menu.Item>
  );
}
