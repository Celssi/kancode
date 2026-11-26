'use client';

import { Box } from '@chakra-ui/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function Markdown({ children }: { children: string }) {
  return (
    <Box
      fontSize="sm"
      lineHeight="1.6"
      css={{
        '& h1, & h2, & h3': { fontWeight: 600, mt: 3, mb: 1 },
        '& h1': { fontSize: 'lg' },
        '& h2': { fontSize: 'md' },
        '& p': { my: 1.5 },
        '& ul, & ol': { pl: 5, my: 1.5 },
        '& ul': { listStyleType: 'disc' },
        '& ol': { listStyleType: 'decimal' },
        '& code': {
          fontFamily: 'mono',
          fontSize: '0.85em',
          bg: 'bg.muted',
          px: 1,
          borderRadius: 'sm',
        },
        '& pre': {
          bg: 'bg.muted',
          p: 3,
          borderRadius: 'md',
          overflowX: 'auto',
          my: 2,
        },
        '& pre code': { bg: 'transparent', p: 0 },
        '& a': { color: 'purple.fg', textDecoration: 'underline' },
        '& input[type=checkbox]': { mr: 1.5 },
      }}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </Box>
  );
}
