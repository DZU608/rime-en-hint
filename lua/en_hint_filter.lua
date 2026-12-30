-- 词影 · Rime En-Hint (https://github.com/uranus-dev/rime-en-hint)
-- Cross-platform offline Chinese -> English vocabulary hint filter for Rime / librime-lua.
-- Works on Android (fcitx5-android), Windows (Weasel), macOS (Squirrel),
-- iOS (Hamster), and Linux (fcitx5-rime / ibus-rime).
-- Compatible with Lua 5.1, 5.3, 5.4, and LuaJIT.

local M = {}

local function utf8_char_count(s)
  if not s then return 0 end
  local count = 0
  for i = 1, #s do
    local b = s:byte(i)
    if b < 0x80 or b >= 0xC0 then
      count = count + 1
    end
  end
  return count
end

local function has_ascii_alnum(s)
  return s:find("[A-Za-z0-9]") ~= nil
end

local function safe_require_table(mod_name)
  local ok, tbl = pcall(require, mod_name)
  if ok and type(tbl) == "table" then
    return tbl
  end
  return nil
end

local function read_config(env)
  local cfg = {
    min_chars = 2,
    max_chars = 6,
    max_candidates = 8,
    show_phonetic = false,
    format = "plain",
    separator = " · ",
    max_comment_len = 32,
  }

  local engine = env and env.engine
  local schema = engine and engine.schema
  local config = schema and schema.config
  if not config then
    return cfg
  end

  local ok_min, v_min = pcall(function() return config:get_int("en_hint/min_chars") end)
  if ok_min and type(v_min) == "number" and v_min >= 1 then
    cfg.min_chars = v_min
  end

  local ok_max, v_max = pcall(function() return config:get_int("en_hint/max_chars") end)
  if ok_max and type(v_max) == "number" and v_max >= cfg.min_chars then
    cfg.max_chars = v_max
  end

  local ok_mc, v_mc = pcall(function() return config:get_int("en_hint/max_candidates") end)
  if ok_mc and type(v_mc) == "number" and v_mc >= 0 then
    cfg.max_candidates = v_mc
  end

  local ok_ph, v_ph = pcall(function() return config:get_bool("en_hint/show_phonetic") end)
  if ok_ph and type(v_ph) == "boolean" then
    cfg.show_phonetic = v_ph
  end

  local ok_fmt, v_fmt = pcall(function() return config:get_string("en_hint/format") end)
  if ok_fmt and type(v_fmt) == "string" and #v_fmt > 0 then
    cfg.format = v_fmt
  end

  local ok_sep, v_sep = pcall(function() return config:get_string("en_hint/separator") end)
  if ok_sep and type(v_sep) == "string" and #v_sep > 0 then
    cfg.separator = v_sep
  end

  local ok_mcl, v_mcl = pcall(function() return config:get_int("en_hint/max_comment_len") end)
  if ok_mcl and type(v_mcl) == "number" and v_mcl > 0 then
    cfg.max_comment_len = v_mcl
  end

  return cfg
end

local function parse_entry(raw)
  local t = type(raw)
  if t == "string" then
    local tab_pos = raw:find("\t", 1, true)
    if tab_pos then
      return raw:sub(1, tab_pos - 1), raw:sub(tab_pos + 1)
    end
    local pipe_pos = raw:find("|", 1, true)
    if pipe_pos then
      return raw:sub(1, pipe_pos - 1), raw:sub(pipe_pos + 1)
    end
    return raw, nil
  elseif t == "table" then
    return raw[1], raw[2]
  end
  return nil, nil
end

local function format_hint(word, phonetic, show_phonetic, fmt)
  local body = word
  if show_phonetic and phonetic and #phonetic > 0 then
    body = word .. " /" .. phonetic .. "/"
  end
  if fmt == "brackets" then
    return "[" .. body .. "]"
  elseif fmt == "parens" then
    return "(" .. body .. ")"
  elseif fmt == "dot" then
    return "· " .. body
  else
    return body
  end
end

function M.init(env)
  env.en_dict = safe_require_table("en_hint_dict") or {}
  env.en_user = safe_require_table("en_hint_user") or {}
  env.en_cfg = read_config(env)
end

function M.func(input, env)
  local ctx = env.engine and env.engine.context
  if not ctx or not ctx:get_option("en_hint") then
    for cand in input:iter() do
      yield(cand)
    end
    return
  end

  local cfg = env.en_cfg or {
    min_chars = 2,
    max_chars = 6,
    max_candidates = 8,
    show_phonetic = false,
    format = "plain",
    separator = " · ",
    max_comment_len = 32,
  }
  local dict = env.en_dict
  local user_dict = env.en_user
  local show_phonetic = cfg.show_phonetic
  if ctx:get_option("en_hint_phonetic") == true then
    show_phonetic = true
  end

  local idx = 0
  local max_cands = cfg.max_candidates
  for cand in input:iter() do
    idx = idx + 1
    if max_cands == 0 or idx <= max_cands then
      local text = cand.text
      if text and not has_ascii_alnum(text) then
        local clen = utf8_char_count(text)
        if clen >= cfg.min_chars and clen <= cfg.max_chars then
          local raw = (user_dict and user_dict[text]) or (dict and dict[text])
          if raw then
            local word, phonetic = parse_entry(raw)
            if word and #word > 0 then
              local g = cand.get_genuine and cand:get_genuine() or cand
              local old = g.comment or ""
              if utf8_char_count(old) <= cfg.max_comment_len and not old:find(word, 1, true) then
                local hint = format_hint(word, phonetic, show_phonetic, cfg.format)
                if #old > 0 then
                  g.comment = old .. cfg.separator .. hint
                else
                  g.comment = hint
                end
              end
            end
          end
        end
      end
    end
    yield(cand)
  end
end

function M.fini(env)
  env.en_dict = nil
  env.en_user = nil
  env.en_cfg = nil
end

return M
