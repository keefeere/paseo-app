#pragma once
#import "ENRMUIKit.h"

NS_ASSUME_NONNULL_BEGIN

@class StyleConfig;

@interface TextViewLayoutManager : NSLayoutManager

@property (nonatomic, strong) StyleConfig *config;
@property (nonatomic, copy, nullable) NSArray<NSValue *> *searchHighlightRanges;
@property (nonatomic, strong, nullable) RCTUIColor *searchHighlightBackgroundColor;

@end

NS_ASSUME_NONNULL_END
