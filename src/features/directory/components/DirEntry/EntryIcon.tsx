import Icon from "@/shared/components/elements/Icon";
import { classNames } from "@/shared/utils";
import { entryIconColor, useFileTypeExtensions } from "@/shared/formats";
import { SYSTEM_ENTRY_ICON_SIZE } from "@/shared/constants";
import { useSystemIcon } from "@/shared/providers/SystemIconsProvider";

import { FOLDER_ICON, getFileIcon } from "@sito/file-icons";

import type { EntryIconProps } from "./types";
import { systemEntryIconKey } from "./utils";

// The entry's leading visual: a lazy-loaded thumbnail when available, else — under the native macOS
// style — the Finder icon for the item, else a folder glyph or a file-type glyph resolved from the
// extension (zip, audio, code, …), which also shows while the Finder icon loads.
const EntryIcon = ({
  path,
  colorfulFileTypes,
  isDir,
  tags,
  extension,
  imgSrc,
  imgRef,
  finishLoad,
  folderThumbnails,
}: EntryIconProps) => {
  // Subscribed here rather than passed down: the glyph must change the moment the user remaps an
  // extension in Settings, without every DirEntry having to thread the map through.
  const fileTypes = useFileTypeExtensions();
  const iconColor = entryIconColor({
    isDir,
    extension,
    tags,
    extensions: fileTypes,
    colorfulFileTypes,
  });
  const systemIcon = useSystemIcon(
    systemEntryIconKey(path, isDir),
    SYSTEM_ENTRY_ICON_SIZE,
  );

  return (
    <div
      className={classNames(
        "icon",
        isDir && "is_dir",
        folderThumbnails.length > 0 && "has_folder_thumbnails",
      )}
    >
      {isDir && folderThumbnails.length > 0 ? (
        <>
          <Icon
            icon={FOLDER_ICON}
            style={iconColor ? { color: iconColor } : undefined}
          />
          <span
            className="folder_thumbnails"
            data-count={folderThumbnails.length}
            aria-hidden="true"
          >
            {folderThumbnails.map((thumbnail) => (
              <img
                key={thumbnail.src}
                className={classNames(
                  "folder_thumbnail",
                  thumbnail.isSvg && "is_svg",
                )}
                src={thumbnail.src}
                decoding="async"
                draggable={false}
              />
            ))}
          </span>
        </>
      ) : imgSrc ? (
        <img
          ref={imgRef}
          src={imgSrc}
          decoding="async"
          onLoad={finishLoad}
          onError={finishLoad}
        />
      ) : systemIcon ? (
        <img
          className="system_icon"
          src={systemIcon}
          decoding="async"
          draggable={false}
          alt=""
        />
      ) : (
        <Icon
          icon={isDir ? FOLDER_ICON : getFileIcon(fileTypes, extension)}
          style={iconColor ? { color: iconColor } : undefined}
        />
      )}
    </div>
  );
};

export { EntryIcon };
