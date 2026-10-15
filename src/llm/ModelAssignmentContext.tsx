import { createContext, useContext } from 'react';

// Global preset preferences for dialogs that sit deep below App (image assistant).
export type ModelAssignmentContextValue = {
  assistantConnectionId?: string;
  imageConnectionId?: string;
  assignAssistantConnection: (connectionId: string) => void;
  assignImageConnection: (connectionId: string) => void;
};

const noop = () => undefined;

export const ModelAssignmentContext = createContext<ModelAssignmentContextValue>({
  assignAssistantConnection: noop,
  assignImageConnection: noop,
});

export function useModelAssignmentContext() {
  return useContext(ModelAssignmentContext);
}
