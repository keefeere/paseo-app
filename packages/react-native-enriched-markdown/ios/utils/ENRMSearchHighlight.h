#pragma once

#import "ENRMUIKit.h"
#import "StyleConfig.h"
#import <Foundation/Foundation.h>

#ifdef __cplusplus
#import <React/RCTConversions.h>
#endif

NS_ASSUME_NONNULL_BEGIN

/// Temporary layout-manager attribute key used to draw transient programmatic search highlights
/// without mutating NSTextStorage (leaving Copy, Markdown/RTF/HTML export, Quote, and selection untouched).
extern NSAttributedStringKey const ENRMSearchHighlightBackgroundAttributeName;

@interface ENRMSearchHighlightConfig : NSObject

@property (nonatomic, copy) NSString *blockText;
@property (nonatomic, assign) NSInteger occurrenceIndex;
@property (nonatomic, assign) NSInteger expectedMatchCount;
@property (nonatomic, copy) NSArray<NSValue *> *ranges;
@property (nonatomic, strong, nullable) RCTUIColor *backgroundColor;
@property (nonatomic, strong, nullable) RCTUIColor *foregroundColor;

- (BOOL)isEqualToConfig:(nullable ENRMSearchHighlightConfig *)other;

@end

/// Aligns authoritative UTF-16 `ranges` from `sourceBlock` onto `renderedBlock`.
/// Every non-whitespace character must match 1-to-1 in order; returns nil (fail closed) on mismatch.
NSArray<NSValue *> *_Nullable ENRMAlignBlockRanges(NSString *sourceBlock, NSString *renderedBlock,
                                                   NSArray<NSValue *> *ranges);

/// Clears any previously applied transient search highlight temporary attributes on `textView`.
void ENRMClearSearchHighlightOnTextView(ENRMPlatformTextView *_Nullable textView);

/// Applies (or clears when `config` is nil) transient search highlights across a GFM segment tree.
void ENRMApplySearchHighlightToSegmentViews(NSArray<RCTUIView *> *segmentViews,
                                            ENRMSearchHighlightConfig *_Nullable config,
                                            StyleConfig *_Nullable styleConfig);

/// Applies (or clears when `config` is nil) transient search highlights on a single CommonMark text view.
void ENRMApplySearchHighlightToSingleTextView(ENRMPlatformTextView *_Nullable textView,
                                              NSArray<NSValue *> *_Nullable blockRanges,
                                              ENRMSearchHighlightConfig *_Nullable config,
                                              StyleConfig *_Nullable styleConfig);

#ifdef __cplusplus
template <typename HighlightPropsT>
static inline ENRMSearchHighlightConfig *_Nullable ENRMSearchHighlightFromProps(const HighlightPropsT &props)
{
  if (props.ranges.empty()) {
    return nil;
  }
  NSMutableArray<NSValue *> *ranges = [NSMutableArray arrayWithCapacity:props.ranges.size()];
  for (const auto &entry : props.ranges) {
    if (entry.start < 0 || entry.length <= 0) {
      continue;
    }
    [ranges addObject:[NSValue valueWithRange:NSMakeRange((NSUInteger)entry.start, (NSUInteger)entry.length)]];
  }
  if (ranges.count == 0) {
    return nil;
  }
  ENRMSearchHighlightConfig *config = [[ENRMSearchHighlightConfig alloc] init];
  config.blockText = [[NSString alloc] initWithUTF8String:props.blockText.c_str()] ?: @"";
  config.occurrenceIndex = (NSInteger)props.occurrenceIndex;
  config.expectedMatchCount = (NSInteger)props.expectedMatchCount;
  config.ranges = ranges;
  config.backgroundColor = props.backgroundColor ? RCTUIColorFromSharedColor(props.backgroundColor) : nil;
  config.foregroundColor = props.color ? RCTUIColorFromSharedColor(props.color) : nil;
  return config;
}
#endif

NS_ASSUME_NONNULL_END
