'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Box,
  Button,
  Container,
  Heading,
  HStack,
  Image,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import { api } from '@/lib/apiClient';
import { Alert } from '@/components/ui/alert';
import { errorMessage } from '@shared/errors';

interface ClientInfo {
  clientName: string;
  redirectHost: string;
}

type Info =
  | { key: string; client: ClientInfo; error: null }
  | { key: string; client: null; error: string };

/**
 * Asks the signed-in owner whether an MCP client may use Kancode. The
 * answer is sent to the server, which hands back where to redirect.
 */
export function OAuthConsent() {
  const params = useSearchParams();
  const query = params.toString();
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    api<ClientInfo>(`/api/oauth/authorize?${query}`)
      .then(client => setInfo({ key: query, client, error: null }))
      .catch((error: unknown) =>
        setInfo({ key: query, client: null, error: errorMessage(error) })
      );
  }, [query]);

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'deny');
    setFailure(null);
    try {
      const { redirect } = await api<{ redirect: string }>(
        '/api/oauth/authorize',
        { request: Object.fromEntries(params), approve }
      );
      window.location.assign(redirect);
    } catch (error) {
      setFailure(errorMessage(error));
      setBusy(null);
    }
  };

  const current = info?.key === query ? info : null;

  return (
    <Box
      as="main"
      id="sisalto"
      minH="100dvh"
      display="flex"
      alignItems="center"
      justifyContent="center"
      px={4}
      bg="bg.canvas"
    >
      <Container maxW="sm">
        <Stack
          gap={6}
          align="center"
          bg="bg.panel"
          borderRadius="3xl"
          px={{ base: 6, md: 8 }}
          py={{ base: 10, md: 12 }}
          borderWidth="1px"
          borderColor="border"
        >
          <Image
            src="/icons/icon-192x192.png"
            alt=""
            boxSize="64px"
            borderRadius="2xl"
          />
          {current === null ? <Spinner /> : null}
          {current?.error ? (
            <Alert status="error" title={current.error} borderRadius="xl" />
          ) : null}
          {current?.client ? (
            <>
              <Box textAlign="center">
                <Heading as="h1" size="lg" mb={2}>
                  Yhdistetäänkö {current.client.clientName}?
                </Heading>
                <Text color="fg.muted" fontSize="sm">
                  Sovellus saa lukea taulua, luoda ja hioa tikettejä, käynnistää
                  ja pysäyttää agentin, hyväksyä riskiarvioita ja mergetä PR:iä.
                </Text>
                <Text color="fg.subtle" fontSize="xs" mt={3}>
                  Paluuosoite: {current.client.redirectHost}
                </Text>
              </Box>
              {failure ? (
                <Alert status="error" title={failure} borderRadius="xl" />
              ) : null}
              <HStack w="full" gap={3}>
                <Button
                  flex={1}
                  variant="outline"
                  loading={busy === 'deny'}
                  disabled={busy !== null}
                  onClick={() => decide(false)}
                >
                  Estä
                </Button>
                <Button
                  flex={1}
                  colorPalette="purple"
                  loading={busy === 'approve'}
                  disabled={busy !== null}
                  onClick={() => decide(true)}
                >
                  Salli
                </Button>
              </HStack>
            </>
          ) : null}
        </Stack>
      </Container>
    </Box>
  );
}
