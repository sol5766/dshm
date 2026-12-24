/*
 * Copyright (c) 2026 Huawei Device Co., Ltd.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * 模型层的界面文案本地化钩子。
 *
 * 【为什么需要这一层】appstate 是被三端共享的 HAR，没有自己的 resources 目录（文案都寄存在
 * entry / phone 壳里）；而设置写回执这类 message 是**模型产生的纯文本**——它会被插值
 * （SettingsWriteQueue 拼「前一项改动没有生效…」）、会被 `message.length === 0` 判断、
 * 会被当作 `$r(..., message)` 的参数（DesktopDeepSeekProvider 先例），所以不能改成 ResourceStr。
 *
 * 于是这里留一个可注入的纯文本解析器：壳层在能力入口注册（把资源键翻成当前语言），
 * 模型只写 `uiText('已写入 %1$s。', 'desktop_settings_write_ok', [key])`。
 * 没有注册解析器、或键缺失时回落中文原文 —— phone 壳、单测、无资源场景都不会崩。
 */
export type UiTextResolver = (key: string, args: string[]) => string;

let resolver: UiTextResolver | undefined = undefined;

/** 注册/撤销解析器（传 undefined 撤销）。壳层在启动时调用一次。 */
export function setUiTextResolver(next: UiTextResolver | undefined): void {
  resolver = next;
}

/** 按当前注入的解析器取文案；取不到（未注册 / 键缺失 / 读资源异常）时返回中文原文。 */
export function uiText(zh: string, key: string, args: string[]): string {
  if (resolver === undefined) {
    return applyUiTextArgs(zh, args);
  }
  const resolved: string = resolver(key, args);
  if (resolved.length === 0) {
    return applyUiTextArgs(zh, args);
  }
  return resolved;
}

/** 把 %1$s…%9$s 占位替换成实参（回落中文原文时也要带上参数）。 */
function applyUiTextArgs(template: string, args: string[]): string {
  let out: string = template;
  for (let i = 0; i < args.length; i++) {
    out = out.split(`%${i + 1}$s`).join(args[i]);
  }
  return out;
}
