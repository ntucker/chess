import { StyleSheet } from 'react-native';

/** The style of a web view that only works for the app: invisible, but on screen, since one that's laid out keeps running. */
export const hiddenWebView = StyleSheet.create({
  view: { position: 'absolute', width: 1, height: 1, opacity: 0 },
}).view;
