import { Link } from 'expo-router';
import { StyleSheet } from 'react-native';

/** A link inside text to the Licenses page (/licenses). */
export function LicensesLink() {
  return (
    <Link href="/licenses" style={styles.link}>
      Licenses
    </Link>
  );
}

const styles = StyleSheet.create({
  link: { textDecorationLine: 'underline' },
});
