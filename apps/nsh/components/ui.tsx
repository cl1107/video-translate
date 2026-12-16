import type { ComboboxProps, SelectProps } from 'nsh/base'
import type { JSX } from 'nsh'
import { Image, Text, View, signal } from 'nsh'
import {
  Button,
  Checkbox,
  Combobox,
  Input,
  Progress,
  Select,
  Slider,
  Switch,
} from 'nsh/base'
import logo from '../assets/logo.png'
import { appearanceMode, setAppearance, state, workspace } from '../store'

const iconPaths: Record<string, string> = {
  check: 'M5 12l4 4L19 6',
  chevron: 'M6 9l6 6 6-6',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  video: 'M3 5h13v14H3zM16 10l5-3v10l-5-3',
  link: 'M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2',
  captions: 'M2 4h20v16H2zM6 10h2m4 0h6M6 14h6m4 0h2',
  document:
    'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6',
  tasks: 'M3 6l1 1 2-2m-3 7l1 1 2-2m-3 7l1 1 2-2M10 6h11M10 12h11M10 18h11',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  back: 'M12 5l-7 7 7 7M5 12h14',
  folder: 'M3 5h7l2 3h9v11H3z',
  logs: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
}

export function Icon(props: { name: string; size?: number; class?: string }) {
  const d = iconPaths[props.name] ?? 'M4 3h16v18H4z'
  const size = props.size ?? 16
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`
  return (
    <Image
      src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
      class={props.class ?? 'tint-foreground'}
      style={{ width: size, height: size, flexShrink: 0 }}
    />
  )
}

export function Logo() {
  return <Image src={logo} class="h-8 w-8" />
}

export function PrimaryButton(props: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Button
      onPress={props.onPress}
      disabled={props.disabled}
      class="h-9 items-center justify-center rounded-md bg-primary px-4 active:opacity-85 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
    >
      <Text class="text-sm text-primary-foreground">{props.label}</Text>
    </Button>
  )
}

export function OutlineButton(props: {
  label: string
  onPress: () => void
  disabled?: boolean
  accessibilityLabel?: string
}) {
  return (
    <Button
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      class="h-9 items-center justify-center rounded-md border border-border bg-background px-4 hover:bg-muted active:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
    >
      <Text class="text-sm text-foreground">{props.label}</Text>
    </Button>
  )
}

export function GhostButton(props: {
  label: string
  testID?: string
  selected?: boolean
  onPress: () => void
}) {
  return (
    <Button
      onPress={props.onPress}
      testID={props.testID}
      selected={props.selected}
      class={`h-8 items-center justify-center rounded-md px-3 focus-visible:outline-2 focus-visible:outline-ring ${props.selected ? 'bg-primary' : 'hover:bg-muted active:bg-accent'}`}
    >
      <Text
        class={
          props.selected
            ? 'text-sm font-medium text-primary-foreground'
            : 'text-sm text-muted-foreground'
        }
      >
        {props.label}
      </Text>
    </Button>
  )
}

export function WorkflowButton(props: {
  name: string
  label: string
  selected?: boolean
  compact?: boolean
  onPress: () => void
}) {
  return (
    <Button
      onPress={props.onPress}
      selected={props.selected}
      accessibilityLabel={props.label}
      class={`h-8 flex-row items-center gap-1.5 rounded-md px-2.5 hover:bg-muted active:bg-accent focus-visible:outline-2 focus-visible:outline-ring selected:bg-muted ${props.compact ? 'px-2' : ''}`}
    >
      <Icon
        name={props.name}
        class={props.selected ? undefined : 'tint-muted-foreground'}
      />
      <If when={!props.compact}>
        <Text
          class={
            props.selected
              ? 'text-sm font-medium text-foreground'
              : 'text-sm text-muted-foreground'
          }
        >
          {props.label}
        </Text>
      </If>
    </Button>
  )
}

export function SegmentedButton(props: {
  name: string
  label: string
  selected?: boolean
  badge?: string
  danger?: boolean
  onPress: () => void
}) {
  const badgeClass = () =>
    props.danger
      ? 'text-xs font-medium text-destructive'
      : props.selected
        ? 'text-xs font-medium text-foreground'
        : 'text-xs font-medium text-muted-foreground'
  return (
    <Button
      onPress={props.onPress}
      selected={props.selected}
      class="h-8 flex-row items-center gap-1.5 rounded-md px-2.5 focus-visible:outline-2 focus-visible:outline-ring selected:bg-background"
    >
      <Icon
        name={props.name}
        class={props.selected ? undefined : 'tint-muted-foreground'}
      />
      <Text
        class={
          props.selected
            ? 'text-sm font-medium text-foreground'
            : 'text-sm text-muted-foreground'
        }
      >
        {props.label}
      </Text>
      <If when={!!props.badge}>
        <View
          class={`h-5 min-w-5 items-center justify-center rounded-full px-1.5 ${props.selected ? 'bg-muted' : 'bg-background'}`}
        >
          <Text class={badgeClass()}>{props.badge ?? ''}</Text>
        </View>
      </If>
    </Button>
  )
}

export function NavButton(props: {
  name: string
  label: string
  selected?: boolean
  onPress: () => void
  align?: 'start' | 'center'
}) {
  const start = props.align === 'start'
  return (
    <Button
      onPress={props.onPress}
      selected={props.selected}
      class={`h-8 flex-row items-center gap-2 rounded-md px-2 hover:bg-muted active:bg-accent focus-visible:outline-2 focus-visible:outline-ring selected:bg-accent ${start ? 'w-full justify-start' : 'justify-center'}`}
    >
      <Icon
        name={props.name}
        class={props.selected ? undefined : 'tint-muted-foreground'}
      />
      <Text
        class={
          props.selected
            ? 'text-sm text-foreground'
            : 'text-sm text-muted-foreground'
        }
      >
        {props.label}
      </Text>
    </Button>
  )
}

export function Field(props: {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  masked?: boolean
  multiline?: boolean
  class?: string
  accessibilityLabel?: string
}) {
  return (
    <Input
      value={props.value}
      placeholder={props.placeholder}
      masked={props.masked}
      multiline={props.multiline}
      accessibilityLabel={props.accessibilityLabel}
      onChange={({ value }) => props.onChange(value)}
      class={`h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring ${props.multiline ? 'min-h-20 py-2' : ''} ${props.class ?? ''}`}
    />
  )
}

export function LabeledField(props: {
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  masked?: boolean
}) {
  return (
    <View class="gap-2">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <Field
        value={props.value}
        accessibilityLabel={props.label}
        placeholder={props.placeholder}
        onChange={props.onChange}
        masked={props.masked}
      />
    </View>
  )
}

export function LabeledSwitch(props: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Switch
      checked={props.checked}
      onChange={({ checked }) => props.onChange(checked)}
      class="flex-row items-center gap-3"
      trackClass="w-11 rounded-full bg-muted p-0.5 transition-colors checked:bg-primary"
      thumbClass="size-5 rounded-full bg-background transition-transform checked:translate-x-5"
    >
      <Text class="text-sm text-foreground">{props.label}</Text>
    </Switch>
  )
}

export function BarProgress(props: { value: number }) {
  return (
    <Progress
      value={props.value}
      class="h-2"
      trackClass="h-2 overflow-hidden rounded-full bg-muted"
      indicatorClass="h-2 rounded-full bg-chart-1"
    />
  )
}

export function Timeline(props: {
  value: number
  max: number
  onChange: (value: number) => void
  range?: [number, number]
  onRangeChange?: (start: number, end: number) => void
}) {
  const isRange = props.range != null
  return (
    <Slider
      value={isRange ? props.range : props.value}
      min={0}
      max={Math.max(props.max, 0.1)}
      step={0.05}
      class="h-6"
      trackClass="h-6 justify-center"
      indicatorClass="h-1.5 rounded-full bg-muted"
      rangeClass="h-1.5 rounded-full bg-chart-1"
      thumbClass="size-4 rounded-full bg-primary"
      onChange={({ value }) => {
        if (Array.isArray(value)) props.onRangeChange?.(value[0], value[1])
        else props.onChange(value)
      }}
    />
  )
}

export function SectionCard(props: { children?: JSX.Element; class?: string }) {
  return (
    <View
      class={`gap-4 rounded-xl border border-border bg-card p-5 ${props.class ?? ''}`}
    >
      {props.children}
    </View>
  )
}

export function ThemeButton() {
  const modes = ['system', 'light', 'dark'] as const
  return (
    <Button
      onPress={() => {
        const index = modes.indexOf(appearanceMode())
        setAppearance(modes[(index + 1) % modes.length])
      }}
      class="h-8 w-8 items-center justify-center rounded-md hover:bg-muted active:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      accessibilityLabel="外观"
    >
      <Icon name="sun" size={16} />
    </Button>
  )
}

export function BurnCheckbox() {
  return (
    <Checkbox
      checked={state().burn}
      onChange={({ checked }) => workspace.setBurn(checked)}
      class="flex-row items-center gap-2"
      indicatorClass="size-3.5 items-center justify-center rounded-xs border border-input bg-background checked:bg-primary"
      indicator={
        <If when={state().burn}>
          <Icon name="check" size={10} class="tint-primary-foreground" />
        </If>
      }
    >
      <Text class="text-xs text-muted-foreground">烧录硬字幕</Text>
    </Checkbox>
  )
}

export function StyledSelect(
  props: Pick<
    SelectProps,
    'items' | 'value' | 'onChange' | 'accessibilityLabel' | 'trigger'
  >
) {
  return (
    <Select
      items={props.items}
      value={props.value}
      onChange={props.onChange}
      accessibilityLabel={props.accessibilityLabel}
      trigger={props.trigger}
      popupClass="rounded-md border border-border bg-popover p-1 shadow-md"
      itemClass="group rounded-md px-3 py-2 focus:bg-accent"
      renderItem={item => (
        <Text class="text-sm text-popover-foreground group-selected:font-medium">
          {item.title}
        </Text>
      )}
    />
  )
}

export function AutocompleteField(props: {
  label: string
  placeholder: string
  value: string
  items: ComboboxProps['items']
  emptyMessage: string
  onOpen: () => void
  onChange: (value: string) => void
}) {
  const open = signal(false)
  const browsing = signal(false)

  return (
    <View class="gap-2">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <Combobox
        class="h-9 min-w-0 items-stretch rounded-md border border-input bg-background focus-within:border-ring"
        inputClass="min-w-0 flex-1 px-3 text-sm text-foreground placeholder:text-muted-foreground"
        accessibilityLabel={props.label}
        inputTestID={props.label}
        placeholder={
          browsing() && props.value ? props.value : props.placeholder
        }
        // Keep the editable query as the field value, including custom IDs and
        // edits within an existing ID. Close after a single list choice.
        multiple
        open={open()}
        query={browsing() ? '' : props.value}
        value={props.value ? [props.value] : []}
        items={props.items}
        onOpenChange={event => {
          open.set(event.open)
          if (event.open) {
            browsing.set(event.reason === 'triggerPress')
            props.onOpen()
          } else {
            browsing.set(false)
          }
        }}
        onQueryChange={({ query }) => {
          browsing.set(false)
          if (query !== props.value) props.onChange(query)
        }}
        onChange={({ value }) => {
          const chosen = value.find(item => item !== props.value)
          if (chosen !== undefined) props.onChange(chosen)
          browsing.set(false)
          open.set(false)
        }}
        triggerButton={
          <View class="w-9 items-center justify-center rounded-r-md hover:bg-muted">
            <Icon name="chevron" size={14} />
          </View>
        }
        popupClass="rounded-md border border-border bg-popover p-1 shadow-md"
        listClass="max-h-56"
        itemClass="group rounded-md px-3 py-2 focus:bg-accent"
        renderItem={item => (
          <Text class="text-sm text-popover-foreground group-selected:font-medium">
            {item.title}
          </Text>
        )}
        empty={
          <Text class="px-3 py-2 text-sm text-muted-foreground">
            {props.emptyMessage}
          </Text>
        }
      />
    </View>
  )
}

export function ServiceSelect() {
  const summary = () => {
    const current = state()
    const settings = current.settings
    const route =
      current.kind === 'document'
        ? (settings.polish_route ?? settings.translate_route)
        : settings.translate_route
    const service = settings.llm_services.find(
      item =>
        item.id === (route?.service_id ?? settings.selected_llm_service_id)
    )
    const model =
      route?.model ||
      (route?.service_id === settings.translate_route?.service_id
        ? settings.translate_route?.model
        : undefined)
    return (
      [service?.name, model].filter(Boolean).join(' · ') || '未配置模型服务'
    )
  }
  return (
    <Text class="text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
      {summary()}
    </Text>
  )
}

export function OptionField(props: {
  label: string
  value: string
  items: { value: string; title: string }[]
  onChange: (value: string) => void
}) {
  const title = () =>
    props.items.find(item => item.value === props.value)?.title ?? props.value
  return (
    <View class="gap-2">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <StyledSelect
        items={props.items}
        value={props.value}
        onChange={({ value }) => {
          if (value) props.onChange(value)
        }}
        accessibilityLabel={props.label}
        trigger={
          <View class="h-9 flex-row items-center justify-between gap-2 rounded-md border border-input bg-background px-3 hover:bg-muted">
            <Text
              class="min-w-0 flex-1 text-sm text-foreground"
              style={{ numberOfLines: 1 }}
            >
              {title()}
            </Text>
            <Icon name="chevron" size={14} />
          </View>
        }
      />
    </View>
  )
}
