-- A PDF highlight made on another KOReader device arrives with the page position it was made
-- at in the same file. It must be placed as a page-position item, on the open book and in a
-- closed book's sidecar, and acked with the serialized position its key is built from, so the
-- device does not send it back and the server stops offering it.

local sidecar_store = {}
package.loaded["docsettings"] = {
    open = function()
        return {
            readSetting = function(_, key) return sidecar_store[key] end,
            saveSetting = function(_, key, value) sidecar_store[key] = value end,
            makeTrue = function(_, key) sidecar_store[key] = true end,
            flush = function() end,
        }
    end,
}
package.loaded["ui/event"] = {
    new = function(_, name, payload) return { name = name, payload = payload } end,
}
package.loaded["ui/uimanager"] = { setDirty = function() end }
package.loaded["logger"] = { dbg = function() end }
package.loaded["ffi/sha2"] = { md5 = function(value) return value end }
package.loaded["util"] = {
    trim = function(value) return tostring(value or ""):match("^%s*(.-)%s*$") end,
}
package.loaded["bookorbit_capabilities"] = {}
package.loaded["ui/widget/booklist"] = {}
package.loaded["libs/libkoreader-lfs"] = {}

package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path

local BookOrbitAnnotations = require("bookorbit_annotations")
local BookOrbitSidecar = require("bookorbit_sidecar")

local function assertEqual(actual, expected, label)
    if actual ~= expected then
        error(string.format("%s: expected %s, got %s", label, tostring(expected), tostring(actual)))
    end
end

local function addEntry(overrides)
    local entry = {
        serverId = 3001,
        version = 1,
        datetime = "2026-11-02 18:20:05",
        datetimeUpdated = nil,
        drawer = "lighten",
        color = "yellow",
        text = "the bias-variance trade-off",
        note = "made on the Paperwhite",
        chapter = "3 Linear Models",
        posFormat = "pdf",
        pos0 = '{"page":31,"x":197.91,"y":267.11}',
        pos1 = '{"page":31,"x":213.84,"y":239.98}',
        pageno = 31,
    }
    for key, value in pairs(overrides or {}) do entry[key] = value end
    return entry
end

local function pagingUi()
    local events, saved_into_pdf = {}, {}
    local ui
    ui = {
        paging = true,
        document = {
            configurable = { text_wrap = 1 },
            getPageCount = function() return 120 end,
        },
        highlight = {
            writePdfAnnotation = function(_, action, item) table.insert(saved_into_pdf, { action, item }) end,
            getExtendedHighlightPage = function(_, pos0, pos1, page)
                assertEqual(ui.document.configurable.text_wrap, 0, "parts are computed in native positions")
                return {
                    pos0 = { x = page == pos0.page and pos0.x or 10, y = page == pos0.page and pos0.y or 10 },
                    pos1 = { x = page == pos1.page and pos1.x or 500, y = page == pos1.page and pos1.y or 700 },
                    pboxes = { page = page },
                }
            end,
        },
        annotation = {
            annotations = {},
            addItem = function(self, item)
                table.insert(self.annotations, item)
                return #self.annotations
            end,
        },
        handleEvent = function(_, event) table.insert(events, event) end,
    }
    return ui, events, saved_into_pdf
end

-- Live: a new single-page highlight is drawn from its page position.
local ui, events, saved_into_pdf = pagingUi()
local applied, _, touched = BookOrbitAnnotations.applyLive(ui, { add = { addEntry() } })
local item = ui.annotation.annotations[1]

assertEqual(#ui.annotation.annotations, 1, "live: the highlight is added")
assertEqual(item.page, 31, "live: the item sits on its page")
assertEqual(type(item.pos0), "table", "live: pos0 is a page position")
assertEqual(item.pos0.page, 31, "live: pos0 page")
assertEqual(item.pos0.x, 197.91, "live: pos0 x")
assertEqual(item.pos1.y, 239.98, "live: pos1 y")
assertEqual(item.datetime, "2026-11-02 18:20:05", "live: the identity datetime is kept")
assertEqual(item.note, "made on the Paperwhite", "live: the note comes along")
assertEqual(item.ext, nil, "live: a single-page highlight needs no parts")
assertEqual(touched, 1, "live: one highlight touched")
assertEqual(events[1].payload.nb_highlights_added, 1, "live: KOReader counts the new highlight")
assertEqual(#saved_into_pdf, 1, "live: KOReader may write it into the PDF as for its own highlights")
assertEqual(applied[1].status, "applied", "live: acked as applied")
assertEqual(applied[1].verified, true, "live: acked as verified")
assertEqual(applied[1].pos0, '{"page":31,"x":197.91,"y":267.11}', "live: ack carries the key's pos0")
assertEqual(applied[1].pos1, '{"page":31,"x":213.84,"y":239.98}', "live: ack carries pos1")

local normalized = BookOrbitSidecar.normalizeAnnotations(ui.annotation.annotations)
assertEqual(normalized[1].pos0, '{"page":31,"x":197.91,"y":267.11}', "live: it uploads under the same key it came with")

-- Live: delivered again (an ack was lost), it is recognised and not duplicated.
applied = BookOrbitAnnotations.applyLive(ui, { add = { addEntry({ note = "edited since" }) } })
assertEqual(#ui.annotation.annotations, 1, "live: a redelivery does not duplicate the highlight")
assertEqual(item.note, "edited since", "live: a redelivery updates the fields")
assertEqual(applied[1].verified, true, "live: a redelivery is acked as verified")

-- Live: a highlight across pages gets one part per page, as KOReader's own do.
ui = pagingUi()
applied = BookOrbitAnnotations.applyLive(ui, { add = { addEntry({
    serverId = 3002,
    datetime = "2026-11-02 18:30:00",
    pos0 = '{"page":40,"x":100.00,"y":600.00}',
    pos1 = '{"page":42,"x":120.50,"y":80.00}',
}) } })
item = ui.annotation.annotations[1]
assertEqual(applied[1].status, "applied", "live: a cross-page highlight is applied")
assertEqual(item.ext[40].pos0.x, 100, "live: the first part starts at the highlight")
assertEqual(item.ext[41].pos1.y, 700, "live: a middle part covers the page")
assertEqual(item.ext[42].pos1.x, 120.5, "live: the last part ends at the highlight")
assertEqual(ui.document.configurable.text_wrap, 1, "live: reflow mode is restored")

-- Live: a position past the end of this file cannot be placed.
ui = pagingUi()
applied = BookOrbitAnnotations.applyLive(ui, { add = { addEntry({ pos0 = '{"page":500,"x":1.00,"y":1.00}', pos1 = '{"page":500,"x":2.00,"y":2.00}' }) } })
assertEqual(applied[1].status, "failed", "live: a page outside the document fails")
assertEqual(#ui.annotation.annotations, 0, "live: nothing is drawn for it")

-- Live: a page position never lands in a reflowable book.
local rolling = { rolling = true, document = {}, annotation = { annotations = {} }, handleEvent = function() end }
applied = BookOrbitAnnotations.applyLive(rolling, { add = { addEntry() } })
assertEqual(applied[1].status, "failed", "live: a page position in an EPUB fails")

-- Closed book: a single-page highlight is written into the sidecar.
sidecar_store = {}
local sapplied, _, stouched = BookOrbitAnnotations.applySidecar("/books/deep-learning.pdf", { add = { addEntry() } })
local stored = sidecar_store.annotations and sidecar_store.annotations[1]
assertEqual(stouched, 1, "sidecar: one highlight touched")
assertEqual(stored.page, 31, "sidecar: stored on its page")
assertEqual(type(stored.pos1), "table", "sidecar: stored as a page position")
assertEqual(stored.bookorbit_pending_verification, nil, "sidecar: nothing is left to verify for a page position")
assertEqual(sidecar_store.annotations_externally_modified, true, "sidecar: KOReader re-reads it on open")
assertEqual(sapplied[1].status, "applied", "sidecar: acked as applied")
assertEqual(sapplied[1].pos0, '{"page":31,"x":197.91,"y":267.11}', "sidecar: ack carries the key's pos0")

-- Closed book: a highlight across pages waits for the book to be opened.
sidecar_store = {}
sapplied, _, stouched = BookOrbitAnnotations.applySidecar("/books/deep-learning.pdf", { add = { addEntry({
    pos0 = '{"page":40,"x":100.00,"y":600.00}',
    pos1 = '{"page":42,"x":120.50,"y":80.00}',
}) } })
assertEqual(sapplied[1].status, "failed", "sidecar: a cross-page highlight is left for the open book")
assertEqual(stouched, 0, "sidecar: the sidecar is not touched")
assertEqual(sidecar_store.annotations, nil, "sidecar: nothing is written")

print("bookorbit_pdf_add_apply_test: ok")
