idf_component_register(
    SRCS "main.c" "gpio_link.c"
    INCLUDE_DIRS "."
    REQUIRES esp_driver_gpio esp_rom esp_hw_support esp_timer
)
