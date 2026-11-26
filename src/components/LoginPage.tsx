'use client';

import { useState } from 'react';
import {
  Box,
  Button,
  Container,
  Heading,
  Image,
  Text,
  VStack,
} from '@chakra-ui/react';
import { FcGoogle } from 'react-icons/fc';
import { useAuth } from '@/context/AuthContext';
import { Alert } from '@/components/ui/alert';

export default function LoginPage({ denied }: { denied?: boolean }) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    denied ? 'Tällä tilillä ei ole pääsyä Kancodeen.' : null
  );
  const { signInWithGoogle } = useAuth();

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      setError(
        code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user'
          ? 'Kirjautumisikkuna estettiin tai suljettiin.'
          : code === 'auth/unauthorized-domain'
            ? 'Tämä osoite ei ole sallittu kirjautumiseen.'
            : err instanceof Error
              ? err.message
              : 'Kirjautuminen epäonnistui.'
      );
    } finally {
      setIsLoading(false);
    }
  };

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
        <VStack
          gap={6}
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
            boxSize="72px"
            borderRadius="2xl"
          />
          <Box textAlign="center">
            <Heading as="h1" size="2xl" mb={2}>
              Kancode
            </Heading>
            <Text color="fg.muted">Tiketistä mergeen Claude-agenteilla</Text>
          </Box>
          {error && <Alert status="error" title={error} borderRadius="xl" />}
          <Button
            w="full"
            size="lg"
            onClick={handleGoogleSignIn}
            loading={isLoading}
            variant="outline"
            borderRadius="full"
          >
            <FcGoogle />
            Kirjaudu Google-tilillä
          </Button>
        </VStack>
      </Container>
    </Box>
  );
}
