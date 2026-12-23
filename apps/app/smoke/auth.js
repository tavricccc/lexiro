import { Appearance } from "react-native"; Appearance.setColorScheme ??= () => {};
const account = { uid: "mock", name: "測試", email: "", photo: null };
export class SignInCancelled extends Error {}
export const useAuth = () => state;
const state = { ready: true, account };
export const currentAccount = () => account;
export const idToken = async () => "t";
export const firebaseAuth = () => null;
export const signIn = async () => {}; export const signOut = async () => {}; export const deleteAccount = async () => {};
