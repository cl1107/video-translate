import { Text, View } from 'nsh'
import {
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  Popover,
} from 'nsh/base'

const thumbClass =
  'size-4 rounded-full border-2 border-background focus-visible:outline-2 focus-visible:outline-ring'

export function SubtitleColorField(props: {
  label: string
  value: string
  fallback: string
  onChange: (value: string) => void
}) {
  const value = () => {
    const hex = props.value.trim().replace(/^#/, '')
    return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : props.fallback
  }

  return (
    <View class="flex-1 gap-2">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <Popover
        align="start"
        offset={4}
        popupClass="w-64 rounded-lg border border-border bg-popover p-3"
        trigger={
          <View
            role="button"
            accessibilityLabel={`选择${props.label}，当前 ${value()}`}
            class="h-9 flex-row items-center gap-2 rounded-md border border-input bg-background px-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <View
              style={{ backgroundColor: value() }}
              class="size-5 rounded border border-border"
            />
            <Text class="text-sm text-foreground">{value()}</Text>
          </View>
        }
      >
        <ColorPicker
          class="gap-2"
          value={value()}
          format="hex"
          onChangeEnd={({ formatted }) => {
            const hex = formatted.slice(0, 7).toUpperCase()
            if (hex !== value()) props.onChange(hex)
          }}
        >
          <ColorArea
            class="h-28"
            panelClass="rounded-md"
            thumbClass={thumbClass}
            fillThumb
            accessibilityLabel="饱和度与亮度"
          />
          <ColorSlider
            class="h-6 justify-center px-2"
            trackClass="h-3 rounded-full"
            thumbClass={thumbClass}
            fillThumb
            accessibilityLabel="色相"
          />
          <ColorField
            class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            accessibilityLabel={`${props.label}十六进制值`}
          />
        </ColorPicker>
      </Popover>
    </View>
  )
}
