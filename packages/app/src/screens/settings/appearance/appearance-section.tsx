import { AppearanceText as Text } from "@/appearance/text";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  SYNTAX_THEME_OPTIONS,
  type SyntaxThemeId,
  type SyntaxThemeOption,
} from "@getpaseo/highlight/themes";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DropdownTrigger } from "@/components/ui/dropdown-trigger";
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { ThemePicker } from "@/appearance/theme-picker";
import { FormTextInput } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import {
  MAX_CODE_FONT_SIZE,
  MAX_CONTENT_FONT_SIZE,
  MAX_UI_BASE_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
  MIN_CONTENT_FONT_SIZE,
  MIN_UI_BASE_FONT_SIZE,
  parseClampedFontSize,
  sanitizeFontFamily,
  useAppSettings,
  type AppSettings,
  type ContentWidthPreset,
} from "@/hooks/use-settings";
import { DEFAULT_MONO_FONT_STACK, DEFAULT_UI_FONT_STACK } from "@/styles/theme";
import { isNative } from "@/constants/platform";
import { settingsStyles } from "@/styles/settings";
import { AppearancePreview } from "./appearance-preview";
import { Slider } from "@/components/ui/slider";
import {
  MAX_TEXT_LINE_HEIGHT_PERCENT,
  MAX_TEXT_SPACING_PERCENT,
  MAX_UI_SPACING_PERCENT,
  MIN_SPACING_PERCENT,
  MIN_TEXT_LINE_HEIGHT_PERCENT,
  MIN_TEXT_SPACING_PERCENT,
} from "@/appearance/spacing";

type SpacingSetting =
  | "uiSpacingPercent"
  | "textSpacingPercent"
  | "textLineHeightPercent"
  | "sidebarSpacingPercent";

const SPACING_RANGES: Record<SpacingSetting, { minimum: number; maximum: number }> = {
  uiSpacingPercent: { minimum: MIN_SPACING_PERCENT, maximum: MAX_UI_SPACING_PERCENT },
  textSpacingPercent: { minimum: MIN_TEXT_SPACING_PERCENT, maximum: MAX_TEXT_SPACING_PERCENT },
  textLineHeightPercent: {
    minimum: MIN_TEXT_LINE_HEIGHT_PERCENT,
    maximum: MAX_TEXT_LINE_HEIGHT_PERCENT,
  },
  sidebarSpacingPercent: { minimum: MIN_TEXT_SPACING_PERCENT, maximum: MAX_UI_SPACING_PERCENT },
};

function SpacingRow({ setting }: { setting: SpacingSetting }) {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const persistedValue = settings[setting];
  const [draft, setDraft] = useState(persistedValue);
  useEffect(() => setDraft(persistedValue), [persistedValue]);
  const label = t(`settings.appearance.spacing.${setting}`);
  const commit = useCallback(
    (percent: number) => {
      if (percent !== settings[setting]) void updateSettings({ [setting]: percent });
    },
    [setting, settings, updateSettings],
  );
  // Persist after dragging: changing the theme mid-drag remounts web appearance boundaries.
  return (
    <SettingsRow
      label={label}
      hint={t(`settings.appearance.spacing.${setting}Hint`)}
      controlLayout="fill"
    >
      <View style={styles.spacingControl}>
        <View style={styles.sliderTrack}>
          <Slider
            value={draft}
            minimumValue={SPACING_RANGES[setting].minimum}
            maximumValue={SPACING_RANGES[setting].maximum}
            step={1}
            accessibilityLabel={label}
            onValueChange={setDraft}
            onSlidingComplete={commit}
          />
        </View>
        <Text style={styles.spacingValue}>{draft}%</Text>
      </View>
    </SettingsRow>
  );
}

// Platform default stacks can be the bare native tokens ("normal"/"monospace");
// those read as a bug, so show a human label in the placeholder instead.
const BARE_DEFAULT_STACKS: ReadonlySet<string> = new Set(["normal", "monospace"]);

function resolveDefaultStackPlaceholder(t: TFunction, stack: string): string {
  return BARE_DEFAULT_STACKS.has(stack) ? t("settings.appearance.fonts.systemDefault") : stack;
}

// Local size string (digits only) -> preview override number. Empty/invalid
// yields undefined so the preview falls back to the committed theme value.
function sizeDraftToOverride(value: string): number | undefined {
  if (value.length === 0) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// ---------------------------------------------------------------------------
// Fonts: family text fields + numeric size fields (commit on blur/submit)
// ---------------------------------------------------------------------------

interface FontFamilyRowProps {
  title: string;
  hint: string;
  accessibilityLabel: string;
  placeholder: string;
  value: string;
  draft: string;
  onChangeDraft: (value: string) => void;
  onCommit: (value: string) => string;
}

function FontFamilyRow({
  title,
  hint,
  accessibilityLabel,
  placeholder,
  value,
  draft,
  onChangeDraft,
  onCommit,
}: FontFamilyRowProps) {
  const inputRef = useRef<EditingTextInputHandle>(null);
  const handleCommit = useCallback(() => {
    const committed = onCommit(draft);
    inputRef.current?.replaceText(committed);
  }, [draft, onCommit]);

  // Resync from the committed value when it changes elsewhere.
  useEffect(() => {
    onChangeDraft(value);
    inputRef.current?.replaceText(value);
    // Only resync on external value changes, not on local keystrokes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <SettingsRow label={title} hint={hint} controlLayout="fill">
      <FormTextInput
        ref={inputRef}
        initialValue={draft}
        onChangeText={onChangeDraft}
        onBlur={handleCommit}
        onSubmitEditing={handleCommit}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        inputStyle={styles.fontFamilyInput}
        accessibilityLabel={accessibilityLabel}
      />
    </SettingsRow>
  );
}

interface FontSizeRowProps {
  title: string;
  hint: string;
  accessibilityLabel: string;
  draft: string;
  onChangeDraft: (value: string) => void;
  onCommit: () => string;
}

function FontSizeRow({
  title,
  hint,
  accessibilityLabel,
  draft,
  onChangeDraft,
  onCommit,
}: FontSizeRowProps) {
  const inputRef = useRef<EditingTextInputHandle>(null);
  const handleCommit = useCallback(() => {
    const committed = onCommit();
    inputRef.current?.replaceText(committed);
  }, [onCommit]);

  return (
    <SettingsRow label={title} hint={hint}>
      <View style={styles.sizeField}>
        <FormTextInput
          ref={inputRef}
          initialValue={draft}
          onChangeText={onChangeDraft}
          onBlur={handleCommit}
          onSubmitEditing={handleCommit}
          keyboardType="number-pad"
          inputMode="numeric"
          selectTextOnFocus
          frameStyle={styles.sizeFrame}
          inputStyle={styles.sizeInput}
          accessibilityLabel={accessibilityLabel}
        />
        <Text style={styles.unit}>px</Text>
      </View>
    </SettingsRow>
  );
}

// ---------------------------------------------------------------------------
function ContentWidthRow({
  value,
  onChange,
}: {
  value: AppSettings["contentWidth"];
  onChange: (value: ContentWidthPreset) => void;
}) {
  const { t } = useTranslation();
  const options = useMemo(
    () => [
      { value: "default" as const, label: t("settings.appearance.layout.contentWidthDefault") },
      { value: "wide" as const, label: t("settings.appearance.layout.contentWidthWide") },
      { value: "full" as const, label: t("settings.appearance.layout.contentWidthFull") },
    ],
    [t],
  );

  return (
    <SettingsRow
      label={t("settings.appearance.layout.contentWidth")}
      hint={
        typeof value === "number"
          ? t("settings.appearance.layout.contentWidthCustom", { width: value })
          : t("settings.appearance.layout.contentWidthHint")
      }
    >
      <SegmentedControl<ContentWidthPreset>
        testID="content-width-options"
        value={typeof value === "number" ? null : value}
        onValueChange={onChange}
        options={options}
      />
    </SettingsRow>
  );
}

// ---------------------------------------------------------------------------
// Syntax highlight theme picker (commits immediately)
// ---------------------------------------------------------------------------

function syntaxLabelForId(id: SyntaxThemeId): string {
  const option = SYNTAX_THEME_OPTIONS.find((entry) => entry.id === id);
  return option ? option.label : id;
}

interface SyntaxMenuItemProps {
  option: SyntaxThemeOption;
  selected: boolean;
  onChange: (id: SyntaxThemeId) => void;
}

function SyntaxMenuItem({ option, selected, onChange }: SyntaxMenuItemProps) {
  const handleSelect = useCallback(() => {
    onChange(option.id);
  }, [onChange, option.id]);
  return (
    <DropdownMenuItem selected={selected} onSelect={handleSelect}>
      {option.label}
    </DropdownMenuItem>
  );
}

interface SyntaxRowProps {
  value: SyntaxThemeId;
  onChange: (id: SyntaxThemeId) => void;
}

function SyntaxRow({ value, onChange }: SyntaxRowProps) {
  const { t } = useTranslation();
  const selectedLabel = syntaxLabelForId(value);
  return (
    <SettingsRow
      label={t("settings.appearance.syntax.highlightTheme")}
      hint={t("settings.appearance.syntax.highlightThemeHint")}
    >
      <DropdownMenu>
        <DropdownTrigger
          accessibilityLabel={t("settings.appearance.syntax.highlightThemeAccessibility", {
            value: selectedLabel,
          })}
        >
          {selectedLabel}
        </DropdownTrigger>
        <DropdownMenuContent side="bottom" align="end" width={200}>
          {SYNTAX_THEME_OPTIONS.map((option) => (
            <SyntaxMenuItem
              key={option.id}
              option={option}
              selected={value === option.id}
              onChange={onChange}
            />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SettingsRow>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function AppearanceSection() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const showInterfaceFontFamilyRow = !isNative;
  const uiFontPlaceholder = resolveDefaultStackPlaceholder(t, DEFAULT_UI_FONT_STACK);
  const monoFontPlaceholder = resolveDefaultStackPlaceholder(t, DEFAULT_MONO_FONT_STACK);

  const [uiFontDraft, setUiFontDraft] = useState(settings.uiFontFamily);
  const [monoFontDraft, setMonoFontDraft] = useState(settings.monoFontFamily);
  const [uiBaseSizeDraft, setUiBaseSizeDraft] = useState(String(settings.uiBaseFontSize));
  const [contentSizeDraft, setContentSizeDraft] = useState(String(settings.contentFontSize));
  const [codeSizeDraft, setCodeSizeDraft] = useState(String(settings.codeFontSize));

  // Resync numeric drafts when the committed value changes elsewhere.
  useEffect(() => {
    setUiBaseSizeDraft(String(settings.uiBaseFontSize));
  }, [settings.uiBaseFontSize]);
  useEffect(() => {
    setContentSizeDraft(String(settings.contentFontSize));
  }, [settings.contentFontSize]);
  useEffect(() => {
    setCodeSizeDraft(String(settings.codeFontSize));
  }, [settings.codeFontSize]);

  const handleContentWidthChange = useCallback(
    (contentWidth: ContentWidthPreset) => {
      void updateSettings({ contentWidth });
    },
    [updateSettings],
  );

  const handleSyntaxThemeChange = useCallback(
    (syntaxTheme: SyntaxThemeId) => {
      void updateSettings({ syntaxTheme });
    },
    [updateSettings],
  );

  const commitUiFontFamily = useCallback(
    (value: string) => {
      const sanitized = sanitizeFontFamily(value);
      if (sanitized === null) {
        setUiFontDraft(settings.uiFontFamily);
        return settings.uiFontFamily;
      }
      setUiFontDraft(sanitized);
      if (sanitized !== settings.uiFontFamily) {
        void updateSettings({ uiFontFamily: sanitized });
      }
      return sanitized;
    },
    [settings.uiFontFamily, updateSettings],
  );

  const commitMonoFontFamily = useCallback(
    (value: string) => {
      const sanitized = sanitizeFontFamily(value);
      if (sanitized === null) {
        setMonoFontDraft(settings.monoFontFamily);
        return settings.monoFontFamily;
      }
      setMonoFontDraft(sanitized);
      if (sanitized !== settings.monoFontFamily) {
        void updateSettings({ monoFontFamily: sanitized });
      }
      return sanitized;
    },
    [settings.monoFontFamily, updateSettings],
  );

  const handleUiBaseSizeChange = useCallback((value: string) => {
    setUiBaseSizeDraft(value.replace(/[^\d]/g, ""));
  }, []);

  const handleCodeSizeChange = useCallback((value: string) => {
    setCodeSizeDraft(value.replace(/[^\d]/g, ""));
  }, []);

  const handleContentSizeChange = useCallback((value: string) => {
    setContentSizeDraft(value.replace(/[^\d]/g, ""));
  }, []);

  const commitUiBaseSize = useCallback(() => {
    const parsed = parseClampedFontSize(uiBaseSizeDraft, {
      min: MIN_UI_BASE_FONT_SIZE,
      max: MAX_UI_BASE_FONT_SIZE,
    });
    const next = parsed ?? settings.uiBaseFontSize;
    setUiBaseSizeDraft(String(next));
    if (next !== settings.uiBaseFontSize) {
      void updateSettings({ uiBaseFontSize: next });
    }
    return String(next);
  }, [settings.uiBaseFontSize, uiBaseSizeDraft, updateSettings]);

  const commitCodeSize = useCallback(() => {
    const parsed = parseClampedFontSize(codeSizeDraft, {
      min: MIN_CODE_FONT_SIZE,
      max: MAX_CODE_FONT_SIZE,
    });
    const next = parsed ?? settings.codeFontSize;
    setCodeSizeDraft(String(next));
    if (next !== settings.codeFontSize) {
      void updateSettings({ codeFontSize: next });
    }
    return String(next);
  }, [codeSizeDraft, settings.codeFontSize, updateSettings]);

  const commitContentSize = useCallback(() => {
    const parsed = parseClampedFontSize(contentSizeDraft, {
      min: MIN_CONTENT_FONT_SIZE,
      max: MAX_CONTENT_FONT_SIZE,
    });
    const next = parsed ?? settings.contentFontSize;
    setContentSizeDraft(String(next));
    if (next !== settings.contentFontSize) {
      void updateSettings({ contentFontSize: next });
    }
    return String(next);
  }, [contentSizeDraft, settings.contentFontSize, updateSettings]);

  // Live-while-typing: the in-progress drafts drive the preview without
  // committing to the global theme. Empty/invalid fields fall back to the
  // theme value inside the preview.
  const previewOverrides = useMemo(
    () => ({
      contentFontSize: sizeDraftToOverride(contentSizeDraft),
      monoFontFamily: monoFontDraft,
      codeFontSize: sizeDraftToOverride(codeSizeDraft),
    }),
    [codeSizeDraft, contentSizeDraft, monoFontDraft],
  );

  return (
    <View>
      <SettingsSection
        title={t("settings.appearance.spacing.title")}
        info={t("settings.appearance.spacing.info")}
      >
        <SettingsCard>
          <SpacingRow setting="uiSpacingPercent" />
          <SpacingRow setting="textSpacingPercent" />
          <SpacingRow setting="textLineHeightPercent" />
          <SpacingRow setting="sidebarSpacingPercent" />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("settings.appearance.theme.title")}>
        <View style={[settingsStyles.card, styles.themeCard]}>
          <ThemePicker />
        </View>
      </SettingsSection>
      <SettingsSection title={t("settings.appearance.fonts.title")}>
        <SettingsCard>
          {showInterfaceFontFamilyRow ? (
            <FontFamilyRow
              title={t("settings.appearance.fonts.interfaceFont")}
              hint={t("settings.appearance.fonts.interfaceFontHint")}
              accessibilityLabel={t("settings.appearance.fonts.interfaceFontAccessibility")}
              placeholder={uiFontPlaceholder}
              value={settings.uiFontFamily}
              draft={uiFontDraft}
              onChangeDraft={setUiFontDraft}
              onCommit={commitUiFontFamily}
            />
          ) : null}
          <FontSizeRow
            title={t("settings.appearance.fonts.interfaceSize")}
            hint={t("settings.appearance.fonts.interfaceSizeHint")}
            accessibilityLabel={t("settings.appearance.fonts.interfaceSizeAccessibility")}
            draft={uiBaseSizeDraft}
            onChangeDraft={handleUiBaseSizeChange}
            onCommit={commitUiBaseSize}
          />
          <FontSizeRow
            title={t("settings.appearance.fonts.contentSize")}
            hint={t("settings.appearance.fonts.contentSizeHint")}
            accessibilityLabel={t("settings.appearance.fonts.contentSizeAccessibility")}
            draft={contentSizeDraft}
            onChangeDraft={handleContentSizeChange}
            onCommit={commitContentSize}
          />
          <FontFamilyRow
            title={t("settings.appearance.fonts.codeFont")}
            hint={t("settings.appearance.fonts.codeFontHint")}
            accessibilityLabel={t("settings.appearance.fonts.codeFontAccessibility")}
            placeholder={monoFontPlaceholder}
            value={settings.monoFontFamily}
            draft={monoFontDraft}
            onChangeDraft={setMonoFontDraft}
            onCommit={commitMonoFontFamily}
          />
          <FontSizeRow
            title={t("settings.appearance.fonts.codeSize")}
            hint={t("settings.appearance.fonts.codeSizeHint")}
            accessibilityLabel={t("settings.appearance.fonts.codeSizeAccessibility")}
            draft={codeSizeDraft}
            onChangeDraft={handleCodeSizeChange}
            onCommit={commitCodeSize}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("settings.appearance.layout.title")}>
        <SettingsCard>
          <ContentWidthRow value={settings.contentWidth} onChange={handleContentWidthChange} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("settings.appearance.syntax.title")}>
        <SettingsCard>
          <SyntaxRow value={settings.syntaxTheme} onChange={handleSyntaxThemeChange} />
        </SettingsCard>
        <View style={styles.preview}>
          <AppearancePreview overrides={previewOverrides} />
        </View>
      </SettingsSection>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  preview: {
    marginTop: theme.spacing[4],
  },
  themeCard: {
    padding: theme.spacing[3],
  },
  fontFamilyInput: {
    textAlign: "left",
  },
  sizeField: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  sizeFrame: {
    width: 64,
  },
  sizeInput: {
    textAlign: "right",
  },
  unit: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  spacingRow: { flexWrap: "wrap", gap: theme.spacing[2] },
  sliderTrack: { flex: 1, minWidth: 80 },
  spacingControl: {
    width: 200,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  spacingValue: {
    minWidth: 44,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
}));
