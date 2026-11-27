'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Container, Text, VStack } from '@chakra-ui/react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('ErrorBoundary caught an error:', error, errorInfo);
    }
  }

  handleRetry = () => {
    window.location.reload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <Container maxW="md" py={20}>
          <VStack gap={6} align="center">
            <Text fontSize="xl" fontWeight="semibold">
              Jotain meni pieleen
            </Text>
            <Text color="fg.muted" textAlign="center">
              Sovellus kohtasi odottamattoman virheen. Voit ladata sivun
              uudelleen.
            </Text>
            <Button onClick={this.handleRetry} colorPalette="purple" size="lg">
              Yritä uudelleen
            </Button>
          </VStack>
        </Container>
      );
    }

    return this.props.children;
  }
}
