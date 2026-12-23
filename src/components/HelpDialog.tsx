'use client';

import { Heading, Stack, Text } from '@chakra-ui/react';
import { AppDialog } from '@/components/ui/app-dialog';

function HelpSection({ title, children }: { title: string; children: string }) {
  return (
    <Stack gap={1}>
      <Heading size="sm">{title}</Heading>
      <Text fontSize="sm" color="fg.muted">
        {children}
      </Text>
    </Stack>
  );
}

export function HelpDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AppDialog open={open} onClose={onClose} title="Ohje">
      <Stack gap={5}>
        <HelpSection title="Kytke repo">
          Avaa valikosta Kytke repo. Asenna GitHub App haluttuun repositorioon
          ja valitse repo listasta. Sen jälkeen voit luoda tikettejä tähän
          projektiin.
        </HelpSection>
        <HelpSection title="Käynnistä tiketti">
          Luo tiketti, siirrä se Todo-sarakkeeseen ja avaa tiketti. Paina
          Käynnistä agentti. Jos agentti kysyy, vastaa tiketillä. Hyväksy
          riskiarvio, kun suunnitelma näyttää oikealta.
        </HelpSection>
        <HelpSection title="Budjetti">
          Tilastot-näkymässä näet kuukauden kulut ja voit nostaa budjettia. Kun
          kuukausibudjetti on täynnä, uudet ajot jäävät jonoon. Käynnissä olevat
          ajot viedään loppuun.
        </HelpSection>
        <HelpSection title="Paikalliset runnerit">
          Käynnistä omalla koneella npm run runner:local. Valitse otsikon
          kytkimellä pilvi tai paikallinen ajo. Kojelaudan Koneet-osiossa näet,
          mitkä koneet ovat käynnissä.
        </HelpSection>
      </Stack>
    </AppDialog>
  );
}
