import image from '../../../packages/ui-desktop/src/sigma.png'
import { Image, Text, View, StyleSheet } from 'react-native'
import { colors, sizes } from '@saree/design-tokens'
export default function Welcome() {
  return (
    <View style={styles.screen}>
      <View style={styles.brand}>
        <Image
          accessibilityLabel="Sigma ERP"
          source={image}
          style={{
            width: '130%',
            aspectRatio: 1.5,
            position: 'absolute',
            top: '-80%',
            left: '-15%',
          }}
        />
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        Welcome
      </Text>
      <Text style={styles.copy}>
        Your mobile app is ready. Cloud access will be available in a future release.
      </Text>
    </View>
  )
}
const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: sizes.page,
    backgroundColor: colors.background,
    gap: sizes.gap,
  },
  brand: {
    backgroundColor: colors.surface,
    width: sizes.brand * 1.5,
    aspectRatio: 3,
    overflow: 'hidden',
  },
  title: { fontSize: sizes.heading, color: colors.text, fontWeight: '600' },
  copy: { color: colors.secondary, fontSize: sizes.body, lineHeight: 22 },
})
