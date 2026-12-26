# Chọn mã nguồn theo chip:
#   idf.py set-target esp32     -> bản gốc cho ESP32-WROOM-32
#   idf.py set-target esp32s3   -> bản cho ESP32-S3 (các file _s3, dùng Dedicated GPIO)
if("${IDF_TARGET}" STREQUAL "esp32s3")
    set(srcs "main_s3.c" "gpio_link_s3.c")
else()
    set(srcs "main.c" "gpio_link.c")
endif()

idf_component_register(
    SRCS ${srcs}
    INCLUDE_DIRS "."
    REQUIRES esp_driver_gpio esp_rom esp_hw_support esp_timer
)

# Tuỳ chọn chỉ có ở bản ESP32-S3, ví dụ: idf.py -DLOOPBACK_NO_WIRE=1 build
if("${IDF_TARGET}" STREQUAL "esp32s3")
    foreach(opt LOOPBACK_NO_WIRE USE_DEDIC_GPIO FAST_RX)
        if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
            target_compile_definitions(${COMPONENT_LIB} PRIVATE "LINK_${opt}=${${opt}}")
        endif()
    endforeach()
endif()
