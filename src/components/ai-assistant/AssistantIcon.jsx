import React from 'react';
import { Sparkles } from 'lucide-react';

// Shared AI Assistant mark for navigation, headers, and entry points.
export default function AssistantIcon({ size = 24, strokeWidth = 1.7, ...props }) {
  return (
    <Sparkles
      size={size}
      strokeWidth={strokeWidth}
      {...props}
      aria-hidden="true"
      focusable="false"
    />
  );
}
